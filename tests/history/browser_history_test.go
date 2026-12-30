package cloudflare

import (
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/dcon2027-yukidaruma/yukimiru-web-sv/internal/api"
)

// Run inside the backend's cloudflare package via go test -overlay. Export the
// exact S3 keys and body bytes captured by its in-memory storage test double.
func TestExportBrowserHistory(t *testing.T) {
	store, bucket := newFakeStore()
	midnight := time.Date(2026, 12, 20, 15, 0, 0, 0, time.UTC)
	for _, reading := range []struct {
		at   time.Time
		temp float64
	}{
		{midnight, -2.5},
		{midnight.Add(-time.Microsecond), 3.7},
	} {
		err := store.Save(t.Context(), api.Sample{
			DeviceID: "roof-01", Source: api.SourceMeasured, ObservedAt: reading.at,
			Readings: map[string]api.Reading{
				"am2302":  {Status: "ok", Values: map[string]any{"temperature_c": 24.5, "humidity_percent": 80.0}},
				"ds18b20": {Status: "ok", Values: map[string]any{"temperature_c": reading.temp}},
			},
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	objects, err := json.Marshal(bucket.objects)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(os.Getenv("HISTORY_OBJECTS"), objects, 0600); err != nil {
		t.Fatal(err)
	}
}
