package inth

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// ErrorCode is a stable classification. APIError.APICode gives the service's
// more specific reason, which may be newer than this module.
type ErrorCode string

const (
	InvalidRequest     ErrorCode = "invalid_request"
	Unauthorized       ErrorCode = "unauthorized"
	Forbidden          ErrorCode = "forbidden"
	NotFound           ErrorCode = "not_found"
	Conflict           ErrorCode = "conflict"
	RateLimited        ErrorCode = "rate_limited"
	ServerError        ErrorCode = "server_error"
	NetworkError       ErrorCode = "network_error"
	Timeout            ErrorCode = "timeout"
	Aborted            ErrorCode = "aborted"
	UnexpectedResponse ErrorCode = "unexpected_response"
)

// APIError describes a failed call. Use errors.As to inspect it. Error omits
// request data and untrusted response text. Use errors.Is to check cancellation
// or a deadline.
type APIError struct {
	Code       ErrorCode
	Status     int           // HTTP status, or zero if no response arrived.
	APICode    string        `json:"-"`
	RequestID  string        `json:"-"`
	Retryable  bool          // Whether repeating this operation later could help.
	RetryAfter time.Duration // Minimum wait requested by the service, if any.
	reason     string
	cause      error
}

func (e APIError) Error() string {
	message := "inth: " + string(e.Code)
	if e.Status != 0 {
		message += fmt.Sprintf(" (HTTP %d)", e.Status)
	}
	if e.reason != "" {
		message += ": " + e.reason
	}
	return message
}

func (e APIError) GoString() string { return e.Error() }

// Unwrap exposes only context errors. Transport errors can include the full URL.
func (e *APIError) Unwrap() error { return e.cause }

func invalid(reason string) *APIError { return &APIError{Code: InvalidRequest, reason: reason} }

func networkFailure(err error) *APIError {
	if errors.Is(err, context.Canceled) {
		return &APIError{Code: Aborted, cause: context.Canceled}
	}
	var ne net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout()) {
		return &APIError{Code: Timeout, cause: context.DeadlineExceeded, Retryable: true}
	}
	var dns *net.DNSError
	transient := errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) ||
		errors.Is(err, syscall.ECONNRESET) || errors.Is(err, syscall.ECONNREFUSED) ||
		errors.Is(err, syscall.EPIPE) || (errors.As(err, &dns) && dns.IsTemporary)
	return &APIError{Code: NetworkError, Retryable: transient, reason: "could not complete the request"}
}

func retryAfter(value string) time.Duration {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0
	}
	if date, err := http.ParseTime(value); err == nil {
		return max(0, time.Until(date))
	}
	if strings.Trim(value, "0123456789") != "" {
		return 0
	}
	seconds, err := strconv.ParseUint(value, 10, 64)
	const longest = time.Duration(1<<63 - 1)
	if err != nil || seconds > uint64(longest/time.Second) {
		return longest
	}
	return time.Duration(seconds) * time.Second
}

func refusal(res *http.Response, body []byte) *APIError {
	e := &APIError{Status: res.StatusCode, RequestID: res.Header.Get("X-Request-ID"), RetryAfter: retryAfter(res.Header.Get("Retry-After"))}
	// Older endpoints can send a plain string under error. Read each
	// diagnostic independently, with the same precedence as the Node client.
	if doc := parseObject(body); doc != nil {
		cause := doc["cause"].object()
		details := doc["error"].object()
		if !read(cause["code"], &e.APICode) && !read(doc["code"], &e.APICode) {
			read(details["code"], &e.APICode)
		}
		if e.RequestID == "" {
			read(doc["requestId"], &e.RequestID)
		}
	}
	switch e.Status {
	case 401:
		e.Code = Unauthorized
		e.reason = "check INTH_SECRET_KEY"
	case 403:
		e.Code = Forbidden
		e.reason = "check the key's project permissions"
	case 404:
		e.Code = NotFound
	case 408:
		e.Code = Timeout
		e.Retryable = true
		e.cause = context.DeadlineExceeded
	case 409:
		e.Code = Conflict
	case 429:
		e.Code = RateLimited
		e.Retryable = true
	case 500, 502, 503, 504:
		e.Code = ServerError
		e.Retryable = true
	default:
		if e.Status >= 500 {
			e.Code = ServerError
		} else {
			e.Code = InvalidRequest
		}
	}
	switch e.APICode {
	case "identity_tokens_disabled":
		e.reason = "identity tokens are disabled for this project"
	case "identity_conflict":
		e.reason = "the account cannot be linked"
	case "subject_conflict":
		e.reason = "the device cannot be linked"
	}
	return e
}
