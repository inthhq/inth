package inth

import (
	"bytes"
	"encoding/json"
	"strconv"
	"time"
	"unicode/utf8"
)

// A raw value is a slice of a validated response with no surrounding space.
// Only the decoder borrows these slices. Values returned to callers own their data.
type raw []byte
type object map[string]raw

func parseObject(body []byte) object {
	if !utf8.Valid(body) || !json.Valid(body) {
		return nil
	}
	return raw(bytes.TrimSpace(body)).object()
}

func (data raw) object() object {
	fields := make(object)
	if !data.unpack(fields) {
		return nil
	}
	return fields
}

// Decode exact names and reject duplicates, including names spelled with
// different escapes. A struct decoder would also accept case-insensitive matches.
func (data raw) unpack(fields object) bool {
	return data.fields(func(name string, value raw) bool {
		if fields[name] != nil {
			return false
		}
		fields[name] = value
		return true
	})
}

// fields only runs after json.Valid checked the entire document. Locate the
// boundaries of each value without copying nested objects into RawMessages.
func (data raw) fields(visit func(string, raw) bool) bool {
	if len(data) == 0 || data[0] != '{' {
		return false
	}
	data = bytes.TrimSpace(data[1 : len(data)-1])
	for len(data) != 0 {
		end := stringEnd(data)
		name, ok := fieldName(data[:end])
		if !ok {
			return false
		}
		data = bytes.TrimLeft(data[end:], ": \t\r\n")
		end = fieldEnd(data)
		if !visit(name, bytes.TrimSpace(data[:end])) {
			return false
		}
		if end == len(data) {
			break
		}
		data = bytes.TrimSpace(data[end+1:])
	}
	return true
}

func fieldName(quoted raw) (string, bool) {
	if bytes.IndexByte(quoted, '\\') < 0 {
		return string(quoted[1 : len(quoted)-1]), true
	}
	var name string
	err := json.Unmarshal(quoted, &name)
	return name, err == nil
}

// Skip escaped quotes and backslashes in a known-valid JSON string.
func stringEnd(data raw) int {
	for i := 1; i < len(data); i++ {
		switch data[i] {
		case '\\':
			i++
		case '"':
			return i + 1
		}
	}
	return len(data)
}

// Find the next comma outside strings, arrays and nested objects.
func fieldEnd(data raw) int {
	depth := 0
	for i := 0; i < len(data); i++ {
		switch data[i] {
		case '"':
			i += stringEnd(data[i:]) - 1
		case '{', '[':
			depth++
		case '}', ']':
			depth--
		case ',':
			if depth == 0 {
				return i
			}
		}
	}
	return len(data)
}

func read(data raw, dst any) bool {
	return len(data) > 0 && !bytes.Equal(data, []byte("null")) && json.Unmarshal(data, dst) == nil
}

func readBool(data raw, dst *bool) bool {
	switch string(data) {
	case "true":
		*dst = true
	case "false":
		*dst = false
	default:
		return false
	}
	return true
}

func readMap[T any](data raw, dst *map[string]T, decode func(raw) (T, bool)) bool {
	result := make(map[string]T)
	if !data.fields(func(key string, value raw) bool {
		if _, duplicate := result[key]; duplicate {
			return false
		}
		entry, ok := decode(value)
		if !ok {
			return false
		}
		result[key] = entry
		return true
	}) {
		return false
	}
	*dst = result
	return true
}

// A required nullable field must still be present.
func readNullable[T any](data raw, dst **T, decode func(raw, *T) bool) bool {
	if bytes.Equal(data, []byte("null")) {
		return true
	}
	var value T
	if !decode(data, &value) {
		return false
	}
	*dst = &value
	return true
}

func timestamp(data raw) (time.Time, bool) {
	ms, err := strconv.ParseInt(string(data), 10, 64)
	if err != nil || ms < 0 || ms > 8_640_000_000_000_000 {
		return time.Time{}, false
	}
	return time.UnixMilli(ms).UTC(), true
}

func readTime(data raw, dst *time.Time) bool {
	t, ok := timestamp(data)
	*dst = t
	return ok
}

func readRights(data raw, dst *[]string) bool {
	var items []json.RawMessage
	if !read(data, &items) {
		return false
	}
	rights := make([]string, len(items))
	for i, v := range items {
		if !read(raw(v), &rights[i]) {
			return false
		}
	}
	*dst = rights
	return true
}
