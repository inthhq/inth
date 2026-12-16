package inth_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Compile external application code. First prove the same program with a
// correct call builds, then change just the expression under test.
func TestConsumer(t *testing.T) {
	const program = `package main
import (
    "context"
    "github.com/inthhq/inth/packages/go"
)
func process(client *inth.Client, account inth.ExternalID, device inth.SubjectID) bool {
    ctx := context.Background()
    _, _ = client.Identify(ctx, inth.IdentifyParams{ExternalID: account, SubjectID: device})
    _, _ = client.CreateIdentityToken(ctx, inth.Identity{ExternalID: account})
    consent, err := client.CheckConsent(ctx, account, inth.Property("shop.example.com"))
    if err != nil { return false }
    return consent.Category(inth.Analytics) == inth.Granted
}
func main() {}
`
	dir := t.TempDir()
	file := filepath.Join(dir, "worker.go")
	build := func(src string) (string, error) {
		t.Helper()
		if err := os.WriteFile(file, []byte(src), 0600); err != nil {
			t.Fatal(err)
		}
		out, err := exec.Command("go", "build", "-o", filepath.Join(dir, "worker"), file).CombinedOutput()
		return string(out), err
	}
	if out, err := build(program); err != nil {
		t.Fatalf("valid consumer: %v\n%s", err, out)
	}
	for _, tc := range []struct{ name, good, bad, diagnostic string }{
		{"swapped account", "ctx, account,", "ctx, device,", "inth.ExternalID"},
		{"swapped device", "SubjectID: device", "SubjectID: account", "inth.SubjectID"},
		{"missing scope", `, inth.Property("shop.example.com")`, "", "not enough arguments"},
		{"raw category", "inth.Analytics", `"analtyics"`, "inth.Category"},
		{"misspelled constant", "inth.Analytics", "inth.Analtyics", "undefined: inth.Analtyics"},
		{"boolean decision", " == inth.Granted", "", "as bool"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out, err := build(strings.Replace(program, tc.good, tc.bad, 1))
			if err == nil || !strings.Contains(out, tc.diagnostic) {
				t.Fatalf("expected %q, got %v\n%s", tc.diagnostic, err, out)
			}
		})
	}
}
