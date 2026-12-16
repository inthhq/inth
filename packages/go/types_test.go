package inth_test

import (
	"testing"

	"github.com/inthhq/inth/packages/go"
)

func TestZeroConsent(t *testing.T) {
	var absent inth.Decision
	var consent inth.Consent
	if absent != inth.Unspecified || consent.Category(inth.Analytics) != absent || consent.CustomCategory("retention") != absent {
		t.Fatal("the zero result must have no decisions")
	}
}
