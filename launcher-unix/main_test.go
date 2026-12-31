package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestStartupHTMLInSync(t *testing.T) {
	canonical, err := os.ReadFile(filepath.Join("..", "launcher", "Startup.html"))
	if err != nil {
		t.Skip("canonical launcher/Startup.html not found:", err)
	}
	if !bytes.Equal(canonical, embeddedStartupHTML) {
		t.Fatalf("launcher-unix/startup.html is out of sync with launcher/Startup.html")
	}
}

func TestVersionComparison(t *testing.T) {
	if !newerVersion("0.4.19", "0.4.18") {
		t.Fatal("expected 0.4.19 > 0.4.18")
	}
	if newerVersion("0.4.19", "0.4.19") {
		t.Fatal("expected 0.4.19 == 0.4.19")
	}
	if newerVersion("0.4.18", "0.4.19") {
		t.Fatal("expected 0.4.18 < 0.4.19")
	}
	if validateVersion("0.4.x") {
		t.Fatal("expected invalid version to be rejected")
	}
}

func TestLocateBase(t *testing.T) {
	tmp := t.TempDir()
	pub := filepath.Join(tmp, "rezelos-port-1.3", "viewer", "public")
	for _, rel := range baseMarkers {
		p := filepath.Join(pub, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("{}"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got := locateBase(tmp)
	if got != pub {
		t.Fatalf("locateBase = %q, want %q", got, pub)
	}
}

func TestSafeExtractZipRejectsZipSlip(t *testing.T) {
	tmp := t.TempDir()
	badZip := filepath.Join(tmp, "evil.zip")
	f, err := os.Create(badZip)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, err := zw.Create("../../outside.txt")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.WriteString(w, "pwn")
	_ = zw.Close()
	_ = f.Close()

	dest := filepath.Join(tmp, "extract")
	err = safeExtractZip(context.Background(), badZip, dest, 1024*1024)
	if err == nil {
		t.Fatal("expected zip-slip error, got nil")
	}
	if _, statErr := os.Stat(filepath.Join(tmp, "outside.txt")); statErr == nil {
		t.Fatal("zip-slip wrote outside target directory")
	}
}

func TestDownloadAndFeedParsing(t *testing.T) {
	payload := []byte("hello recollection")
	sum := sha256.Sum256(payload)
	hexSum := hex.EncodeToString(sum[:])

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/feed.json" {
			feedJSON := `{
				"base": {"version": "1.3.0", "parts": []},
				"addOn": {"version": "0.4.19", "archive": {"name": "ReCollectioN-AddOn-0.4.19.zip", "url": "http://` + r.Host + `/addon.zip", "size": 18, "sha256": "` + hexSum + `"}},
				"notice": {"id": "n1", "platform": "all", "en": "Hello", "ru": "Привет"}
			}`
			_, _ = io.WriteString(w, feedJSON)
			return
		}
		http.ServeContent(w, r, "addon.zip", time.Unix(0, 0), bytes.NewReader(payload))
	}))
	defer srv.Close()

	feed, err := fetchCatalog(context.Background(), srv.URL+"/feed.json")
	if err != nil {
		t.Fatalf("fetchCatalog failed: %v", err)
	}
	if feed.Notice == nil || feed.Notice.Ru != "Привет" {
		t.Fatalf("expected feed notice, got %+v", feed.Notice)
	}

	dest := filepath.Join(t.TempDir(), "addon.zip")
	err = downloadVerifiedFile(context.Background(), feed.AddOn.Archive, dest, "download", func(Transfer) {})
	if err != nil {
		t.Fatalf("downloadVerifiedFile failed: %v", err)
	}
	got, err := os.ReadFile(dest)
	if err != nil || !bytes.Equal(got, payload) {
		t.Fatalf("downloaded payload mismatch")
	}
}

func TestRangeServingAndActionCSRF(t *testing.T) {
	dataDir := t.TempDir()
	pub := filepath.Join(dataDir, "pub")
	for _, rel := range baseMarkers {
		p := filepath.Join(pub, filepath.FromSlash(rel))
		_ = os.MkdirAll(filepath.Dir(p), 0o755)
		_ = os.WriteFile(p, []byte("0123456789abcdef"), 0o644)
	}
	state := newAppState(dataDir, dataDir, pub)
	h := state.handler(context.Background())

	// CSRF check: missing token must return 403
	reqBad := httptest.NewRequest(http.MethodPost, "/api/action", strings.NewReader(`{"action":"toggle-music"}`))
	wBad := httptest.NewRecorder()
	h.ServeHTTP(wBad, reqBad)
	if wBad.Code != http.StatusForbidden {
		t.Fatalf("expected 403 without CSRF token, got %d", wBad.Code)
	}

	// Valid token returns 204
	reqGood := httptest.NewRequest(http.MethodPost, "/api/action", strings.NewReader(`{"action":"toggle-music"}`))
	reqGood.Header.Set("X-Recollection-Token", state.csrfToken)
	wGood := httptest.NewRecorder()
	h.ServeHTTP(wGood, reqGood)
	if wGood.Code != http.StatusNoContent {
		t.Fatalf("expected 204 with CSRF token, got %d", wGood.Code)
	}

	// Range serving check on game asset
	reqRange := httptest.NewRequest(http.MethodGet, "/data/index.json", nil)
	reqRange.Header.Set("Range", "bytes=0-3")
	wRange := httptest.NewRecorder()
	serveGameFile(wRange, reqRange, []string{pub})
	if wRange.Code != http.StatusPartialContent || wRange.Body.String() != "0123" {
		t.Fatalf("Range GET failed: code=%d body=%q", wRange.Code, wRange.Body.String())
	}

	var snap map[string]interface{}
	if err := json.Unmarshal(state.snapshotJSON(), &snap); err != nil {
		t.Fatal(err)
	}
	if snap["musicMuted"] != true {
		t.Fatalf("expected musicMuted=true after toggle, got %v", snap["musicMuted"])
	}

	// /launcher HTML must inject bridge BEFORE inline script and rewrite CSP for localhost
	reqL := httptest.NewRequest(http.MethodGet, "/launcher", nil)
	wL := httptest.NewRecorder()
	h.ServeHTTP(wL, reqL)
	bodyL := wL.Body.String()
	bridgeIdx := strings.Index(bodyL, `<script src="/__unix_bridge.js"></script>`)
	hostIdx := strings.Index(bodyL, `const host =`)
	if bridgeIdx < 0 || hostIdx < 0 || bridgeIdx > hostIdx {
		t.Fatalf("bridge script missing or ordered after inline script (bridge=%d host=%d)", bridgeIdx, hostIdx)
	}
	if !strings.Contains(bodyL, "connect-src 'self'") || strings.Contains(bodyL, "img-src https://recollection.invalid") {
		t.Fatalf("expected localhost CSP rewrite in /launcher")
	}
}

func makeFakeBase(t *testing.T, pub string) {
	t.Helper()
	for _, rel := range baseMarkers {
		p := filepath.Join(pub, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("{}"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func makeFakeAddOn(t *testing.T, dir string) {
	t.Helper()
	for _, rel := range []string{"viewer/dist/index.html", "Update/i18n/manifest.json"} {
		p := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("{}"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestBaseUpgradeDetection(t *testing.T) {
	dataDir := t.TempDir()
	pub := filepath.Join(dataDir, "Base", "1.2.0", "viewer", "public")
	makeFakeBase(t, pub)
	makeFakeAddOn(t, filepath.Join(dataDir, "AddOn", "0.6.0"))

	s := newAppState(dataDir, dataDir, "")
	s.state.BaseAssets = pub
	s.state.BaseVersion = "1.2.0"
	s.state.AddOnVersion = "0.6.0"
	s.feed = &Feed{
		Base: BaseRelease{
			Version: "1.3.0",
			Parts: []Artifact{
				{Name: "rezelos.7z.001", Size: 100},
				{Name: "rezelos.7z.002", Size: 250},
			},
		},
		AddOn: AddOnRelease{
			Version: "0.6.0",
			Archive: Artifact{Name: "ReCollectioN-AddOn-0.6.0.zip", Size: 50},
		},
	}

	var snap map[string]interface{}
	if err := json.Unmarshal(s.snapshotJSON(), &snap); err != nil {
		t.Fatal(err)
	}
	if snap["canInstall"] != true {
		t.Fatalf("expected canInstall=true for 1.2.0 -> 1.3.0 upgrade, got %v", snap["canInstall"])
	}
	if int64(snap["packageBytes"].(float64)) != 350 {
		t.Fatalf("expected packageBytes=350 (sum of base parts), got %v", snap["packageBytes"])
	}

	s.state.BaseVersion = "1.3.0"
	snap = nil
	if err := json.Unmarshal(s.snapshotJSON(), &snap); err != nil {
		t.Fatal(err)
	}
	if snap["canInstall"] != false {
		t.Fatalf("expected canInstall=false when already at 1.3.0, got %v", snap["canInstall"])
	}
}

func TestNewAppStatePrefersHighestBaseVersion(t *testing.T) {
	dataDir := t.TempDir()
	pub12 := filepath.Join(dataDir, "Base", "1.2.0", "rezelos", "viewer", "public")
	pub13 := filepath.Join(dataDir, "Base", "1.3.0", "rezelos", "viewer", "public")
	makeFakeBase(t, pub12)
	makeFakeBase(t, pub13)

	s := newAppState(dataDir, dataDir, "")
	if s.state.BaseAssets != pub13 {
		t.Fatalf("expected BaseAssets=%q, got %q", pub13, s.state.BaseAssets)
	}
}
