package inth

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"math/rand/v2"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Version is sent with each API call.
const Version = "0.1.0"

const maxResponseBytes = 1 << 20

// Config configures one project. Keep the secret key on the server.
type Config struct {
	ProjectURL string `json:"-"`
	SecretKey  string `json:"-"`
	// HTTPClient supplies the transport and optional per-attempt timeout.
	// New leaves it unchanged and uses neither cookies nor redirects.
	HTTPClient *http.Client `json:"-"`
	// Timeout covers the whole call, including backoff. Zero selects 10 seconds.
	Timeout time.Duration
	// MaxAttempts includes the first call. Zero selects 3. Use 1 to disable
	// retries. The maximum is 5. Token creation always makes one attempt.
	MaxAttempts int
}

func (Config) String() string       { return "inth.Config{redacted}" }
func (cfg Config) GoString() string { return cfg.String() }

// Client shares an HTTP connection pool across concurrent calls. Construct
// one per project with New or NewFromEnv. It caches no decisions or tokens.
type Client struct {
	base          string
	authorization string
	httpClient    http.Client
	timeout       time.Duration
	attempts      int
}

func (Client) String() string     { return "inth.Client{redacted}" }
func (c Client) GoString() string { return c.String() }

// NewFromEnv reads INTH_PROJECT_URL and INTH_SECRET_KEY once at startup.
func NewFromEnv() (*Client, error) {
	return New(Config{ProjectURL: os.Getenv("INTH_PROJECT_URL"), SecretKey: os.Getenv("INTH_SECRET_KEY")})
}

// New validates the configuration without contacting the service. Use an
// HTTPS project URL. Plain HTTP is accepted only for loopback testing.
func New(cfg Config) (*Client, error) {
	base := strings.TrimSpace(cfg.ProjectURL)
	u, err := url.Parse(base)
	if err != nil || u.Hostname() == "" || u.User != nil || strings.ContainsAny(base, "?#\\") || !utf8.ValidString(base) {
		return nil, invalid("set INTH_PROJECT_URL to a project URL without credentials, query or fragment")
	}
	if port := u.Port(); port != "" {
		n, err := strconv.ParseUint(port, 10, 16)
		if err != nil || n == 0 {
			return nil, invalid("invalid project URL port")
		}
	}
	host := strings.ToLower(u.Hostname())
	if u.Scheme != "https" && !(u.Scheme == "http" && (host == "localhost" || net.ParseIP(host).IsLoopback())) {
		return nil, invalid("use HTTPS for INTH_PROJECT_URL")
	}
	key := strings.TrimSpace(cfg.SecretKey)
	if key == "" || strings.IndexFunc(key, func(r rune) bool { return r < '!' || r > '~' }) >= 0 {
		return nil, invalid("set INTH_SECRET_KEY to a non-empty server key without whitespace")
	}
	if cfg.Timeout < 0 || cfg.MaxAttempts < 0 || cfg.MaxAttempts > 5 {
		return nil, invalid("use a non-negative timeout and at most 5 attempts")
	}
	if cfg.Timeout == 0 {
		cfg.Timeout = 10 * time.Second
	}
	if cfg.MaxAttempts == 0 {
		cfg.MaxAttempts = 3
	}
	c := &Client{base: strings.TrimRight(u.String(), "/"), authorization: "Bearer " + key, timeout: cfg.Timeout, attempts: cfg.MaxAttempts}
	if cfg.HTTPClient != nil {
		c.httpClient.Transport = cfg.HTTPClient.Transport
		c.httpClient.Timeout = cfg.HTTPClient.Timeout
	}
	c.httpClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return c, nil
}

type request struct {
	path       string
	identity   *Identity // present only on the two POST routes
	repeatable bool
}

// Each attempt owns its output. A failed decode can never return a partial grant.
func send[T any](ctx context.Context, c *Client, req request, decode func([]byte) (T, bool)) (T, error) {
	var zero T
	if c == nil || c.base == "" {
		return zero, invalid("construct the client with New or NewFromEnv")
	}
	if ctx == nil {
		return zero, invalid("pass a context")
	}
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	deadline, _ := ctx.Deadline()
	var payload []byte
	if req.identity != nil {
		// Identity contains only validated strings.
		payload, _ = json.Marshal(req.identity)
	}
	for attempt := 1; ; attempt++ {
		if err := ctx.Err(); err != nil {
			return zero, req.interrupted(err, nil)
		}
		res, body, failure := c.attempt(ctx, req, payload)
		if err := ctx.Err(); err != nil {
			return zero, req.interrupted(err, res)
		}
		if failure == nil {
			value, ok := decode(body)
			if err := ctx.Err(); err != nil {
				return zero, req.interrupted(err, res)
			}
			if !ok {
				return zero, unexpected(res, "invalid response body")
			}
			return value, nil
		}
		if !req.repeatable {
			failure.Retryable = false
		}
		if !failure.Retryable || attempt >= c.attempts {
			return zero, failure
		}
		delay := failure.RetryAfter
		if delay == 0 {
			delay = rand.N(250 * time.Millisecond << (attempt - 1))
		}
		if delay > 5*time.Second || delay >= time.Until(deadline) {
			return zero, failure
		}
		select {
		case <-ctx.Done():
			return zero, req.interrupted(ctx.Err(), nil)
		case <-time.After(delay):
		}
	}
}

func (req request) interrupted(err error, res *http.Response) *APIError {
	failure := networkFailure(err)
	failure.Retryable = req.repeatable && failure.Retryable
	if res != nil {
		failure.Status = res.StatusCode
		failure.RequestID = res.Header.Get("X-Request-ID")
	}
	return failure
}

func unexpected(res *http.Response, reason string) *APIError {
	return &APIError{Code: UnexpectedResponse, Status: res.StatusCode, RequestID: res.Header.Get("X-Request-ID"), reason: reason}
}

func (c *Client) attempt(ctx context.Context, call request, payload []byte) (*http.Response, []byte, *APIError) {
	method := http.MethodGet
	if payload != nil {
		method = http.MethodPost
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+call.path, bytes.NewReader(payload))
	if err != nil {
		return nil, nil, invalid("check the project URL and request inputs")
	}
	req.Header.Set("Authorization", c.authorization)
	req.Header.Set("User-Agent", "inth-go/"+Version)
	req.Header.Set("X-Inth-SDK", "inth-go@"+Version+"; mode=hosted")
	req.Header.Set("X-Inth-Version", Version)
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.httpClient.Do(req)
	if err != nil {
		return nil, nil, call.interrupted(err, nil)
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 && res.StatusCode < 400 {
		return res, nil, unexpected(res, "project redirected the request, check INTH_PROJECT_URL")
	}
	if res.StatusCode >= 400 && res.Header.Get("X-Vercel-Mitigated") == "challenge" {
		return res, nil, &APIError{Code: RateLimited, Status: res.StatusCode, RequestID: res.Header.Get("X-Request-ID"), RetryAfter: retryAfter(res.Header.Get("Retry-After"))}
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxResponseBytes+1))
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		if err != nil || len(data) > maxResponseBytes {
			data = nil
		}
		return res, nil, refusal(res, data)
	}
	if err != nil {
		return res, nil, call.interrupted(err, res)
	}
	if len(data) > maxResponseBytes {
		return res, nil, unexpected(res, "response exceeds 1 MiB")
	}
	return res, data, nil
}
