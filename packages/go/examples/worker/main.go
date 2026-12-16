// Command worker runs two queued events against a local test server.
// Run it with go run github.com/inthhq/inth/packages/go/examples/worker.
package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
	"sync/atomic"

	"github.com/inthhq/inth/packages/go"
)

// #region docs:process

// Event keeps the account and original property. A grant can change in the queue.
type Event struct {
	Account  inth.ExternalID
	Property string
}

func process(ctx context.Context, client *inth.Client, event Event, record func(context.Context, Event) error) error {
	consent, err := client.CheckConsent(ctx, event.Account, inth.Property(event.Property))
	if err != nil {
		return err // Leave it unsent. The queue can retry a transient error.
	}
	if consent.Category(inth.Analytics) != inth.Granted {
		return nil
	}
	return record(ctx, event)
}

// #endregion docs:process

func main() {
	// Only this demo supplies the service response. In a server, construct
	// one client at startup with inth.NewFromEnv().
	var granted atomic.Bool
	granted.Store(true)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"categories":{"analytics":%t},"optOut":null,"sync":{"externalId":"account","checkedAt":1,"choices":{},"vendors":{},"optOut":null}}`, granted.Load())
	}))
	defer server.Close()
	client, err := inth.New(inth.Config{ProjectURL: server.URL, SecretKey: "offline_example"})
	if err != nil {
		log.Fatal(err)
	}
	queue := []Event{{"account", "shop.example.com"}, {"account", "shop.example.com"}}
	sent := 0
	record := func(context.Context, Event) error { sent++; return nil }
	run := func(event Event) {
		if err := process(context.Background(), client, event, record); err != nil {
			log.Fatal(err)
		}
	}
	run(queue[0])
	fmt.Println("Granted. Total recorded:", sent)
	granted.Store(false) // The person withdrew on another device before the next job.
	run(queue[1])
	fmt.Println("Withdrawn. Total recorded:", sent)
	if sent != 1 {
		log.Fatal("expected one delivery")
	}
}
