package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

var launcherVersion = "0.7.0"

const (
	defaultPort        = 52953
	defaultUpdateURL   = "https://github.com/Jokerister/ReCollectioN/releases/latest/download/feed.json"
	releasesPageURL    = "https://github.com/Jokerister/ReCollectioN/releases"
	readStallTimeout   = 35 * time.Second
	connectTimeout     = 20 * time.Second
	maxArchiveBytes    = 256 * 1024 * 1024
	maxExtractedBytes  = 512 * 1024 * 1024
	maxHdArchiveBytes  = 4 * 1024 * 1024 * 1024
)

var baseMarkers = []string{
	"data/index.json",
	"ui/sprites.json",
	"lib/live2dcubismcore.min.js",
	"live2d/index.json",
}

var immutablePrefixes = []string{
	"/bg/", "/pic/", "/se/", "/voice/", "/bgm/", "/movie/", "/movie-hd/",
	"/live2d/", "/ui/", "/gallery/", "/clut/", "/bgfx/", "/fx/", "/lib/", "/fonts/",
}

var mimeTypes = map[string]string{
	".html":  "text/html; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".css":   "text/css; charset=utf-8",
	".json":  "application/json; charset=utf-8",
	".svg":   "image/svg+xml",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".webp":  "image/webp",
	".woff2": "font/woff2",
	".woff":  "font/woff",
	".ttf":   "font/ttf",
	".otf":   "font/otf",
	".fnt":   "application/xml",
	".moc3":  "application/octet-stream",
	".webm":  "video/webm",
	".mp4":   "video/mp4",
	".ogg":   "audio/ogg",
	".opus":  "audio/ogg",
	".m4a":   "audio/mp4",
	".mp3":   "audio/mpeg",
	".wav":   "audio/wav",
}

type Artifact struct {
	Name   string `json:"name"`
	URL    string `json:"url"`
	Size   int64  `json:"size"`
	Sha256 string `json:"sha256"`
}

type HdMoviesArtifact struct {
	Version string `json:"version"`
	Name    string `json:"name"`
	URL     string `json:"url"`
	Size    int64  `json:"size"`
	Sha256  string `json:"sha256"`
}

func (h *HdMoviesArtifact) toArtifact() Artifact {
	return Artifact{Name: h.Name, URL: h.URL, Size: h.Size, Sha256: h.Sha256}
}

type BaseRelease struct {
	Version  string            `json:"version"`
	Parts    []Artifact        `json:"parts"`
	Opening  *Artifact         `json:"opening,omitempty"`
	HdMovies *HdMoviesArtifact `json:"hdMovies,omitempty"`
}

type AddOnRelease struct {
	Version string   `json:"version"`
	Archive Artifact `json:"archive"`
}

type LauncherRelease struct {
	Version string   `json:"version"`
	Archive Artifact `json:"archive"`
}

type FeedNotice struct {
	ID       string `json:"id,omitempty"`
	Platform string `json:"platform,omitempty"`
	En       string `json:"en,omitempty"`
	Ru       string `json:"ru,omitempty"`
	Ja       string `json:"ja,omitempty"`
	Es       string `json:"es,omitempty"`
	Fr       string `json:"fr,omitempty"`
	Pt       string `json:"pt,omitempty"`
	Vi       string `json:"vi,omitempty"`
}

type Feed struct {
	Base      BaseRelease      `json:"base"`
	AddOn     AddOnRelease     `json:"addOn"`
	Launcher  *LauncherRelease `json:"launcher,omitempty"`
	UpdateURL string           `json:"updateUrl,omitempty"`
	Notice    *FeedNotice      `json:"notice,omitempty"`
}

type InstallState struct {
	BaseAssets   string `json:"baseAssets,omitempty"`
	BaseVersion  string `json:"baseVersion,omitempty"`
	AddOnVersion string `json:"addOnVersion,omitempty"`
}

type LauncherConfig struct {
	Language   string `json:"language,omitempty"`
	MusicMuted bool   `json:"musicMuted,omitempty"`
}

type Transfer struct {
	Phase   string `json:"phase"`
	Name    string `json:"name,omitempty"`
	Current int64  `json:"current"`
	Total   int64  `json:"total"`
}

type appState struct {
	mu           sync.Mutex
	dataDir      string
	portableRoot string
	csrfToken    string
	updateURL    string

	state        InstallState
	cfg          LauncherConfig
	feed         *Feed
	feedNotice   string
	checking     bool
	busy         bool
	opening      bool
	status       string
	errMsg       string
	transfer     *Transfer
	cancelFunc   context.CancelFunc

	subsMu sync.Mutex
	subs   map[chan []byte]struct{}
}

func newAppState(dataDir, portableRoot, initialBase string) *appState {
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	s := &appState{
		dataDir:      dataDir,
		portableRoot: portableRoot,
		csrfToken:    hex.EncodeToString(buf),
		updateURL:    readUpdateURL(portableRoot),
		subs:         make(map[chan []byte]struct{}),
	}
	_ = os.MkdirAll(dataDir, 0o755)
	_ = readJSONFile(filepath.Join(dataDir, "installed.json"), &s.state)
	_ = readJSONFile(filepath.Join(dataDir, "launcher.json"), &s.cfg)
	if s.cfg.Language != "en" && s.cfg.Language != "ru" && s.cfg.Language != "ja" && s.cfg.Language != "es" && s.cfg.Language != "fr" && s.cfg.Language != "pt" && s.cfg.Language != "vi" {
		s.cfg.Language = detectSystemLanguage()
	}
	if initialBase != "" {
		if located := locateBase(initialBase); located != "" {
			s.state.BaseAssets = located
			s.state.BaseVersion = ""
			_ = writeJSONAtomic(filepath.Join(dataDir, "installed.json"), s.state)
		}
	} else if s.state.BaseAssets == "" || !validBase(s.state.BaseAssets) {
		for _, candidate := range baseSearchCandidates(portableRoot, dataDir) {
			if located := locateBase(candidate); located != "" {
				s.state.BaseAssets = located
				break
			}
		}
	}
	return s
}

func baseSearchCandidates(portableRoot, dataDir string) []string {
	candidates := []string{portableRoot, filepath.Join(dataDir, "Base")}
	baseRoot := filepath.Join(dataDir, "Base")
	entries, err := os.ReadDir(baseRoot)
	if err != nil {
		return candidates
	}
	var versionDirs []string
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		if validateVersion(entry.Name()) {
			versionDirs = append(versionDirs, entry.Name())
		}
	}
	sort.Slice(versionDirs, func(i, j int) bool {
		return compareVersions(versionDirs[i], versionDirs[j]) > 0
	})
	for _, name := range versionDirs {
		candidates = append(candidates, filepath.Join(baseRoot, name))
	}
	return candidates
}

func readUpdateURL(portableRoot string) string {
	for _, candidate := range []string{filepath.Join(portableRoot, "update-url.txt")} {
		if raw, err := os.ReadFile(candidate); err == nil {
			val := strings.TrimSpace(string(raw))
			if strings.HasPrefix(val, "https://") {
				return val
			}
		}
	}
	return defaultUpdateURL
}

func detectSystemLanguage() string {
	for _, env := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		v := strings.ToLower(strings.TrimSpace(os.Getenv(env)))
		if strings.HasPrefix(v, "ru") {
			return "ru"
		}
		if strings.HasPrefix(v, "ja") {
			return "ja"
		}
		if strings.HasPrefix(v, "es") {
			return "es"
		}
		if strings.HasPrefix(v, "fr") {
			return "fr"
		}
		if strings.HasPrefix(v, "pt") {
			return "pt"
		}
		if strings.HasPrefix(v, "vi") {
			return "vi"
		}
	}
	return "en"
}

func defaultDataDir(portable bool, exeDir string) string {
	if portable {
		return filepath.Join(exeDir, "Local")
	}
	switch runtime.GOOS {
	case "darwin":
		home, _ := os.UserHomeDir()
		return filepath.Join(home, "Library", "Application Support", "ReCollectioN")
	case "linux":
		if xdg := os.Getenv("XDG_DATA_HOME"); xdg != "" {
			return filepath.Join(xdg, "ReCollectioN")
		}
		home, _ := os.UserHomeDir()
		return filepath.Join(home, ".local", "share", "ReCollectioN")
	default:
		if cfg, err := os.UserConfigDir(); err == nil {
			return filepath.Join(cfg, "ReCollectioN")
		}
		return filepath.Join(exeDir, "Local")
	}
}

func readJSONFile(filePath string, target interface{}) error {
	raw, err := os.ReadFile(filePath)
	if err != nil {
		return err
	}
	raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})
	return json.Unmarshal(raw, target)
}

func writeJSONAtomic(filePath string, v interface{}) error {
	if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	tmp := filePath + ".new"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filePath)
}

func validateVersion(v string) bool {
	parts := strings.Split(strings.TrimSpace(v), ".")
	if len(parts) < 2 || len(parts) > 4 {
		return false
	}
	for _, p := range parts {
		if p == "" {
			return false
		}
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return false
		}
	}
	return true
}

func compareVersions(a, b string) int {
	pa := strings.Split(strings.TrimSpace(a), ".")
	pb := strings.Split(strings.TrimSpace(b), ".")
	n := len(pa)
	if len(pb) > n {
		n = len(pb)
	}
	for i := 0; i < n; i++ {
		var va, vb int
		if i < len(pa) {
			var err error
			va, err = strconv.Atoi(pa[i])
			if err != nil {
				return -1
			}
		}
		if i < len(pb) {
			var err error
			vb, err = strconv.Atoi(pb[i])
			if err != nil {
				return 1
			}
		}
		if va != vb {
			if va > vb {
				return 1
			}
			return -1
		}
	}
	return 0
}

func newerVersion(candidate, installed string) bool {
	if !validateVersion(candidate) {
		return false
	}
	if !validateVersion(installed) {
		return true
	}
	return compareVersions(candidate, installed) > 0
}

func validBase(dir string) bool {
	if dir == "" {
		return false
	}
	for _, rel := range baseMarkers {
		info, err := os.Stat(filepath.Join(dir, filepath.FromSlash(rel)))
		if err != nil || info.IsDir() {
			return false
		}
	}
	return true
}

func locateBase(root string) string {
	if root == "" {
		return ""
	}
	abs, err := filepath.Abs(root)
	if err != nil {
		return ""
	}
	info, err := os.Stat(abs)
	if err != nil || !info.IsDir() {
		return ""
	}
	layouts := func(dir string) []string {
		return []string{
			filepath.Join(dir, "viewer", "public"),
			filepath.Join(dir, "public"),
			dir,
		}
	}
	for _, candidate := range layouts(abs) {
		if validBase(candidate) {
			return candidate
		}
	}
	entries, err := os.ReadDir(abs)
	if err == nil {
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			sub := filepath.Join(abs, entry.Name())
			for _, candidate := range layouts(sub) {
				if validBase(candidate) {
					return candidate
				}
			}
		}
	}
	return ""
}

func validAddOn(dir string) bool {
	if dir == "" {
		return false
	}
	for _, rel := range []string{"viewer/dist/index.html", "Update/i18n/manifest.json"} {
		info, err := os.Stat(filepath.Join(dir, filepath.FromSlash(rel)))
		if err != nil || info.IsDir() {
			return false
		}
	}
	return true
}

func (s *appState) addOnDir(version string) string {
	return filepath.Join(s.dataDir, "AddOn", version)
}

func (s *appState) mediaDir() string {
	return filepath.Join(s.dataDir, "Media")
}

func (s *appState) openingVideoPath() string {
	return filepath.Join(s.mediaDir(), "movie", "opening.webm")
}

func (s *appState) hasHdMovies(reqVersion string) bool {
	hdDir := filepath.Join(s.mediaDir(), "movie-hd")
	if info, err := os.Stat(filepath.Join(hdDir, "index.json")); err != nil || info.IsDir() {
		return false
	}
	if reqVersion == "" {
		return true
	}
	raw, err := os.ReadFile(filepath.Join(hdDir, ".version"))
	if err != nil {
		return false
	}
	return strings.TrimSpace(string(raw)) == reqVersion
}

func (s *appState) canPlay() bool {
	return validBase(s.state.BaseAssets) &&
		validateVersion(s.state.AddOnVersion) &&
		validAddOn(s.addOnDir(s.state.AddOnVersion))
}

func (s *appState) snapshotJSON() []byte {
	s.mu.Lock()
	defer s.mu.Unlock()

	hasBase := validBase(s.state.BaseAssets)
	hasAddOn := validateVersion(s.state.AddOnVersion) && validAddOn(s.addOnDir(s.state.AddOnVersion))
	needBase := !hasBase || (s.state.BaseVersion != "" && s.feed != nil && newerVersion(s.feed.Base.Version, s.state.BaseVersion))
	needAddOn := !hasAddOn || (s.feed != nil && newerVersion(s.feed.AddOn.Version, s.state.AddOnVersion))

	var pkgBytes int64
	if s.feed != nil {
		if needBase {
			for _, p := range s.feed.Base.Parts {
				pkgBytes += p.Size
			}
		}
		if needAddOn {
			pkgBytes += s.feed.AddOn.Archive.Size
		}
		if (needBase || needAddOn) && s.feed.Base.Opening != nil {
			if _, err := os.Stat(s.openingVideoPath()); err != nil {
				pkgBytes += s.feed.Base.Opening.Size
			}
		}
	}

	var bgExists, bgmExists bool
	if hasBase {
		if info, err := os.Stat(filepath.Join(s.state.BaseAssets, "bg", "home_bg001a_memory.png")); err == nil && !info.IsDir() {
			bgExists = true
		}
		if info, err := os.Stat(filepath.Join(s.state.BaseAssets, "bgm", "bgm_sim_title.ogg")); err == nil && !info.IsDir() {
			bgmExists = true
		}
	}

	var baseAvail, addOnAvail, hdAvail string
	var hdSize int64
	var canInstallHd bool
	var noticeObj *FeedNotice
	if s.feed != nil {
		baseAvail = s.feed.Base.Version
		addOnAvail = s.feed.AddOn.Version
		noticeObj = s.feed.Notice
		if s.feed.Base.HdMovies != nil {
			hdAvail = s.feed.Base.HdMovies.Version
			hdSize = s.feed.Base.HdMovies.Size
			canInstallHd = hasBase && hasAddOn && !s.busy && !s.checking && !s.opening && !s.hasHdMovies(hdAvail)
		}
	}

	payload := map[string]interface{}{
		"language":          s.cfg.Language,
		"musicMuted":        s.cfg.MusicMuted,
		"status":            s.status,
		"error":             s.errMsg,
		"transfer":          s.transfer,
		"checking":          s.checking,
		"opening":           s.opening,
		"busy":              s.busy,
		"hasBg":             bgExists,
		"hasBgm":            bgmExists,
		"offline":           s.feedNotice != "",
		"baseVersion":       s.state.BaseVersion,
		"hasLocalBase":      hasBase && s.state.BaseVersion == "",
		"addOnVersion":      s.state.AddOnVersion,
		"launcherVersion":   launcherVersion,
		"baseAvailable":     baseAvail,
		"addOnAvailable":    addOnAvail,
		"launcherAvailable": nil,
		"launcherUpdate":    false,
		"canPlay":           hasBase && hasAddOn && !s.busy && !s.opening,
		"canInstall":        (needBase || needAddOn) && !s.checking && !s.busy && !s.opening,
		"packageBytes":      pkgBytes,
		"hasHdMovies":       s.hasHdMovies(""),
		"hdMoviesAvailable": hdAvail,
		"hdMoviesSize":      hdSize,
		"canInstallHd":      canInstallHd,
		"serverNotice":      noticeObj,
	}
	b, _ := json.Marshal(payload)
	return b
}

func (s *appState) broadcast(raw []byte) {
	if raw == nil {
		raw = s.snapshotJSON()
	}
	s.subsMu.Lock()
	defer s.subsMu.Unlock()
	for ch := range s.subs {
		select {
		case ch <- raw:
		default:
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- raw:
			default:
			}
		}
	}
}

func validateNetworkURI(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return err
	}
	if u.Scheme == "https" {
		return nil
	}
	if u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost") {
		return nil
	}
	return fmt.Errorf("downloads require HTTPS")
}

func validateArtifact(a Artifact, maxSize int64) error {
	if a.Name == "" || a.Name == "." || a.Name == ".." || strings.ContainsAny(a.Name, `/\`) {
		return fmt.Errorf("invalid archive name")
	}
	if a.Size <= 0 || a.Size > maxSize || len(a.Sha256) != 64 {
		return fmt.Errorf("invalid archive size or checksum")
	}
	for _, c := range strings.ToLower(a.Sha256) {
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return fmt.Errorf("invalid archive checksum format")
		}
	}
	return validateNetworkURI(a.URL)
}

func fetchCatalog(ctx context.Context, feedURL string) (*Feed, error) {
	if err := validateNetworkURI(feedURL); err != nil {
		return nil, err
	}
	reqCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, feedURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "ReCollectioN-Launcher/"+launcherVersion)
	client := &http.Client{Timeout: 12 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("catalog server returned HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, err
	}
	var feed Feed
	if err := json.Unmarshal(raw, &feed); err != nil {
		return nil, err
	}
	if !validateVersion(feed.Base.Version) || !validateVersion(feed.AddOn.Version) {
		return nil, fmt.Errorf("catalog contains invalid version")
	}
	if err := validateArtifact(feed.AddOn.Archive, maxArchiveBytes); err != nil {
		return nil, err
	}
	return &feed, nil
}

func (s *appState) checkUpdates(ctx context.Context) {
	s.mu.Lock()
	if s.checking || s.busy {
		s.mu.Unlock()
		return
	}
	s.checking = true
	s.status = "checking"
	s.errMsg = ""
	urlToFetch := s.updateURL
	s.mu.Unlock()
	s.broadcast(nil)

	feed, err := fetchCatalog(ctx, urlToFetch)
	if err == nil && strings.TrimSpace(feed.UpdateURL) != "" {
		nextURL := strings.TrimSpace(feed.UpdateURL)
		if !strings.EqualFold(nextURL, urlToFetch) && validateNetworkURI(nextURL) == nil {
			if migrated, mErr := fetchCatalog(ctx, nextURL); mErr == nil {
				feed = migrated
				urlToFetch = nextURL
			}
		}
	}

	s.mu.Lock()
	s.checking = false
	if err != nil {
		s.status = "checkError"
		s.errMsg = err.Error()
	} else {
		s.feed = feed
		s.updateURL = urlToFetch
		s.status = ""
		s.errMsg = ""
		s.feedNotice = ""
	}
	s.mu.Unlock()
	s.broadcast(nil)
}

func sha256File(ctx context.Context, filePath string) (string, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	buf := make([]byte, 64*1024)
	for {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		n, err := f.Read(buf)
		if n > 0 {
			_, _ = h.Write(buf[:n])
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", err
		}
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func downloadVerifiedFile(ctx context.Context, a Artifact, dest string, phase string, onProgress func(Transfer)) error {
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return err
	}
	if info, err := os.Stat(dest); err == nil && !info.IsDir() && info.Size() == a.Size {
		onProgress(Transfer{Phase: "verify", Name: a.Name, Current: 0, Total: 0})
		sum, sErr := sha256File(ctx, dest)
		if sErr == nil && strings.EqualFold(sum, a.Sha256) {
			return nil
		}
		_ = os.Remove(dest)
	}

	part := dest + ".part"
	var offset int64
	if info, err := os.Stat(part); err == nil {
		if info.Size() > a.Size {
			_ = os.Remove(part)
		} else {
			offset = info.Size()
		}
	}

	if offset < a.Size {
		dlCtx, cancelDL := context.WithCancel(ctx)
		defer cancelDL()

		req, err := http.NewRequestWithContext(dlCtx, http.MethodGet, a.URL, nil)
		if err != nil {
			return err
		}
		req.Header.Set("User-Agent", "ReCollectioN-Launcher/"+launcherVersion)
		if offset > 0 {
			req.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
		}
		client := &http.Client{
			Transport: &http.Transport{
				DialContext: (&net.Dialer{Timeout: connectTimeout}).DialContext,
			},
		}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		defer resp.Body.Close()

		resumed := offset > 0 && resp.StatusCode == http.StatusPartialContent
		if !resumed {
			offset = 0
			if resp.StatusCode != http.StatusOK {
				return fmt.Errorf("server returned HTTP %d for %s", resp.StatusCode, a.Name)
			}
		}

		flags := os.O_CREATE | os.O_WRONLY
		if resumed {
			flags |= os.O_APPEND
		} else {
			flags |= os.O_TRUNC
		}
		out, err := os.OpenFile(part, flags, 0o644)
		if err != nil {
			return err
		}

		stallTimer := time.AfterFunc(readStallTimeout, cancelDL)
		defer stallTimer.Stop()

		buf := make([]byte, 64*1024)
		done := offset
		lastEmit := time.Time{}
		onProgress(Transfer{Phase: phase, Name: a.Name, Current: done, Total: a.Size})
		for {
			n, rErr := resp.Body.Read(buf)
			if n > 0 {
				stallTimer.Reset(readStallTimeout)
				if int64(n) > a.Size-done {
					out.Close()
					_ = os.Remove(part)
					return fmt.Errorf("download exceeded declared size for %s", a.Name)
				}
				if _, wErr := out.Write(buf[:n]); wErr != nil {
					out.Close()
					return wErr
				}
				done += int64(n)
				if time.Since(lastEmit) >= 200*time.Millisecond {
					onProgress(Transfer{Phase: phase, Name: a.Name, Current: done, Total: a.Size})
					lastEmit = time.Now()
				}
			}
			if rErr == io.EOF {
				break
			}
			if rErr != nil {
				out.Close()
				if ctx.Err() != nil {
					return ctx.Err()
				}
				if dlCtx.Err() != nil {
					return fmt.Errorf("download stalled for %s", a.Name)
				}
				return rErr
			}
		}
		if err := out.Close(); err != nil {
			return err
		}
		if done != a.Size {
			return fmt.Errorf("incomplete download for %s", a.Name)
		}
	}

	onProgress(Transfer{Phase: "verify", Name: a.Name, Current: 0, Total: 0})
	sum, err := sha256File(ctx, part)
	if err != nil {
		return err
	}
	if !strings.EqualFold(sum, a.Sha256) {
		_ = os.Remove(part)
		return fmt.Errorf("checksum mismatch for %s", a.Name)
	}
	_ = os.Remove(dest)
	return os.Rename(part, dest)
}

func safeExtractZip(ctx context.Context, zipPath, destDir string, maxOut int64) error {
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer r.Close()

	absDest, err := filepath.Abs(destDir)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(absDest, 0o755); err != nil {
		return err
	}
	prefix := absDest + string(filepath.Separator)
	var totalWritten int64

	for _, f := range r.File {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		rel := filepath.FromSlash(strings.TrimLeft(f.Name, "/\\"))
		target := filepath.Clean(filepath.Join(absDest, rel))
		if target != absDest && !strings.HasPrefix(target, prefix) {
			return fmt.Errorf("invalid path in archive: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			rc.Close()
			return err
		}
		remain := maxOut - totalWritten
		n, copyErr := io.Copy(out, io.LimitReader(rc, remain+1))
		closeErr := out.Close()
		rc.Close()
		if copyErr != nil {
			return copyErr
		}
		if closeErr != nil {
			return closeErr
		}
		totalWritten += n
		if totalWritten > maxOut {
			return fmt.Errorf("archive extraction exceeded size limit")
		}
	}
	return nil
}

func (s *appState) runInstall() {
	s.mu.Lock()
	if s.busy || s.feed == nil {
		s.mu.Unlock()
		return
	}
	feed := *s.feed
	currentState := s.state
	ctx, cancel := context.WithCancel(context.Background())
	s.busy = true
	s.errMsg = ""
	s.status = "preparing"
	s.cancelFunc = cancel
	s.mu.Unlock()
	s.broadcast(nil)

	defer func() {
		cancel()
		s.mu.Lock()
		s.busy = false
		s.transfer = nil
		s.cancelFunc = nil
		s.mu.Unlock()
		s.broadcast(nil)
	}()

	emitProgress := func(tr Transfer) {
		s.mu.Lock()
		s.transfer = &tr
		s.mu.Unlock()
		s.broadcast(nil)
	}

	var installErr error
	// 1. Check Base
	hasValidBase := validBase(currentState.BaseAssets)
	needBase := !hasValidBase || (currentState.BaseVersion != "" && newerVersion(feed.Base.Version, currentState.BaseVersion))
	if needBase {
		sevenZip := findExecutable([]string{"7zz", "7z", "7za"})
		if sevenZip != "" && len(feed.Base.Parts) > 0 {
			installErr = s.installBaseParts(ctx, sevenZip, feed.Base, &currentState, emitProgress)
		} else if hasValidBase {
			installErr = fmt.Errorf("7-Zip (7zz/7z/7za) is required to update the base game from %s to %s — install 7-Zip or click Choose game folder to select an updated viewer/public directory", currentState.BaseVersion, feed.Base.Version)
		} else {
			installErr = fmt.Errorf("local game folder not selected — click Choose game folder and select your extracted viewer/public directory (or install 7-Zip / p7zip)")
		}
	}

	// 2. Best-effort Opening video
	if installErr == nil && feed.Base.Opening != nil {
		op := *feed.Base.Opening
		opPath := s.openingVideoPath()
		if _, err := os.Stat(opPath); err != nil && validateArtifact(op, maxArchiveBytes) == nil {
			_ = downloadVerifiedFile(ctx, op, opPath, "download", emitProgress)
			if errors.Is(ctx.Err(), context.Canceled) {
				installErr = context.Canceled
			}
		}
	}

	// 3. AddOn download & extract
	if installErr == nil {
		hasAddOn := validateVersion(currentState.AddOnVersion) && validAddOn(s.addOnDir(currentState.AddOnVersion))
		if !hasAddOn || newerVersion(feed.AddOn.Version, currentState.AddOnVersion) {
			pkgPath := filepath.Join(s.dataDir, "Downloads", feed.AddOn.Archive.Name)
			if err := downloadVerifiedFile(ctx, feed.AddOn.Archive, pkgPath, "download", emitProgress); err != nil {
				installErr = err
			} else {
				emitProgress(Transfer{Phase: "extractAddOn", Name: feed.AddOn.Archive.Name})
				stage := filepath.Join(s.dataDir, "AddOn", feed.AddOn.Version+".stage")
				finalDir := s.addOnDir(feed.AddOn.Version)
				_ = os.RemoveAll(stage)
				if err := safeExtractZip(ctx, pkgPath, stage, maxExtractedBytes); err != nil {
					installErr = err
				} else if !validAddOn(stage) {
					installErr = fmt.Errorf("downloaded add-on is missing viewer or translation files")
				} else {
					_ = os.RemoveAll(finalDir)
					if err := os.Rename(stage, finalDir); err != nil {
						installErr = err
					} else {
						_ = os.Remove(pkgPath)
						currentState.AddOnVersion = feed.AddOn.Version
						if err := writeJSONAtomic(filepath.Join(s.dataDir, "installed.json"), currentState); err != nil {
							installErr = err
						}
					}
				}
				_ = os.RemoveAll(stage)
			}
		}
	}

	s.mu.Lock()
	if errors.Is(installErr, context.Canceled) {
		s.status = "cancelled"
		s.errMsg = ""
	} else if installErr != nil {
		s.status = "installError"
		s.errMsg = installErr.Error()
	} else {
		s.state = currentState
		s.status = "ready"
		s.errMsg = ""
	}
	s.mu.Unlock()
}

func (s *appState) installBaseParts(ctx context.Context, sevenZip string, base BaseRelease, state *InstallState, emit func(Transfer)) error {
	dlDir := filepath.Join(s.dataDir, "Downloads", "base-"+base.Version)
	firstPart := ""
	for i, part := range base.Parts {
		if err := validateArtifact(part, 4*1024*1024*1024); err != nil {
			return err
		}
		dest := filepath.Join(dlDir, part.Name)
		if i == 0 {
			firstPart = dest
		}
		if err := downloadVerifiedFile(ctx, part, dest, "download", emit); err != nil {
			return err
		}
	}
	stage := filepath.Join(s.dataDir, "Base", base.Version+".stage")
	target := filepath.Join(s.dataDir, "Base", base.Version)
	_ = os.RemoveAll(stage)
	if err := os.MkdirAll(stage, 0o755); err != nil {
		return err
	}
	emit(Transfer{Phase: "extractBase", Name: filepath.Base(firstPart)})
	cmd := exec.CommandContext(ctx, sevenZip, "x", "-y", "-bso0", "-bsp0", "-o"+stage, firstPart)
	if out, err := cmd.CombinedOutput(); err != nil {
		_ = os.RemoveAll(stage)
		if errors.Is(ctx.Err(), context.Canceled) {
			return context.Canceled
		}
		return fmt.Errorf("7-Zip extraction failed: %v %s", err, strings.TrimSpace(string(out)))
	}
	_ = os.RemoveAll(target)
	if err := os.Rename(stage, target); err != nil {
		_ = os.RemoveAll(stage)
		return err
	}
	assets := locateBase(target)
	if assets == "" {
		return fmt.Errorf("extracted base did not contain viewer/public files")
	}
	_ = os.RemoveAll(dlDir)
	state.BaseAssets = assets
	state.BaseVersion = base.Version
	if err := writeJSONAtomic(filepath.Join(s.dataDir, "installed.json"), state); err != nil {
		return err
	}
	s.cleanupOldManagedBases(base.Version, assets)
	return nil
}

func (s *appState) cleanupOldManagedBases(activeVersion, activeAssets string) {
	baseRoot := filepath.Join(s.dataDir, "Base")
	entries, err := os.ReadDir(baseRoot)
	if err != nil {
		return
	}
	absActive := filepath.Clean(activeAssets)
	if a, err := filepath.Abs(activeAssets); err == nil {
		absActive = a
	}
	for _, entry := range entries {
		if !entry.IsDir() || entry.Name() == activeVersion {
			continue
		}
		dir := filepath.Join(baseRoot, entry.Name())
		absDir := filepath.Clean(dir)
		if a, err := filepath.Abs(dir); err == nil {
			absDir = a
		}
		if absActive == absDir || strings.HasPrefix(absActive, absDir+string(filepath.Separator)) {
			continue
		}
		_ = os.RemoveAll(absDir)
	}
}

func (s *appState) runInstallHd() {
	s.mu.Lock()
	if s.busy || s.feed == nil || s.feed.Base.HdMovies == nil {
		s.mu.Unlock()
		return
	}
	hd := *s.feed.Base.HdMovies
	ctx, cancel := context.WithCancel(context.Background())
	s.busy = true
	s.errMsg = ""
	s.status = "preparing"
	s.cancelFunc = cancel
	s.mu.Unlock()
	s.broadcast(nil)

	defer func() {
		cancel()
		s.mu.Lock()
		s.busy = false
		s.transfer = nil
		s.cancelFunc = nil
		s.mu.Unlock()
		s.broadcast(nil)
	}()

	emit := func(tr Transfer) {
		s.mu.Lock()
		s.transfer = &tr
		s.mu.Unlock()
		s.broadcast(nil)
	}

	art := hd.toArtifact()
	var err error
	if err = validateArtifact(art, maxHdArchiveBytes); err == nil {
		zipPath := filepath.Join(s.dataDir, "Downloads", art.Name)
		if err = downloadVerifiedFile(ctx, art, zipPath, "download", emit); err == nil {
			emit(Transfer{Phase: "extractHd", Name: art.Name})
			stage := filepath.Join(s.mediaDir(), "movie-hd-stage")
			_ = os.RemoveAll(stage)
			if err = safeExtractZip(ctx, zipPath, stage, maxHdArchiveBytes); err == nil {
				stagedHd := filepath.Join(stage, "movie-hd")
				if _, statErr := os.Stat(filepath.Join(stagedHd, "index.json")); statErr != nil {
					err = fmt.Errorf("HD video pack missing index.json")
				} else {
					_ = os.WriteFile(filepath.Join(stagedHd, ".version"), []byte(hd.Version+"\n"), 0o644)
					target := filepath.Join(s.mediaDir(), "movie-hd")
					backup := filepath.Join(s.mediaDir(), "movie-hd-old")
					_ = os.RemoveAll(backup)
					if _, tErr := os.Stat(target); tErr == nil {
						_ = os.Rename(target, backup)
					}
					if err = os.Rename(stagedHd, target); err != nil {
						_ = os.Rename(backup, target)
					} else {
						_ = os.RemoveAll(backup)
						_ = os.Remove(zipPath)
					}
				}
			}
			_ = os.RemoveAll(stage)
		}
	}

	s.mu.Lock()
	if errors.Is(err, context.Canceled) {
		s.status = "cancelled"
	} else if err != nil {
		s.status = "installError"
		s.errMsg = err.Error()
	} else {
		s.status = "ready"
	}
	s.mu.Unlock()
}

func (s *appState) buildBridgeScript() string {
	return fmt.Sprintf(`window.ReCollectioNUnixBridge = (() => {
  const token = %q;
  const listeners = [];
  const es = new EventSource('/api/events');
  es.onmessage = ev => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg && msg.navigate) {
        try {
          const lang = msg.language || 'en';
          localStorage.setItem('recollection.lang', lang);
          const key = 'rezelos.settings';
          const cur = JSON.parse(localStorage.getItem(key) || '{}');
          if (!['en', 'ru', 'ja', 'es', 'fr', 'pt', 'vi'].includes(cur.lang)) {
            localStorage.setItem(key, JSON.stringify({ ...cur, lang }));
          }
        } catch {}
        window.location.replace(msg.navigate);
        return;
      }
      for (const fn of listeners) fn({ data: msg });
    } catch {}
  };
  return {
    postMessage(action) {
      fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Recollection-Token': token },
        body: JSON.stringify({ action }),
      }).catch(() => {});
    },
    addEventListener(type, listener) {
      if (type === 'message' && typeof listener === 'function') listeners.push(listener);
    },
  };
})();
`, s.csrfToken)
}

func (s *appState) serveStartupHTML(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	html := bytes.Replace(
		embeddedStartupHTML,
		[]byte(`default-src 'none'; img-src https://recollection.invalid data:; media-src https://recollection.invalid; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`),
		[]byte(`default-src 'none'; img-src 'self' data:; media-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`),
		1,
	)
	html = bytes.Replace(html, []byte("<script>"), []byte("<script src=\"/__unix_bridge.js\"></script>\n<script>"), 1)
	_, _ = w.Write(html)
}

func (s *appState) serveMediaFile(w http.ResponseWriter, r *http.Request, relPath string, contentType string) {
	s.mu.Lock()
	base := s.state.BaseAssets
	s.mu.Unlock()
	if !validBase(base) {
		http.NotFound(w, r)
		return
	}
	full := filepath.Join(base, filepath.FromSlash(relPath))
	f, err := os.Open(full)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}

func (s *appState) gameRoots() []string {
	s.mu.Lock()
	base := s.state.BaseAssets
	addOnVer := s.state.AddOnVersion
	s.mu.Unlock()

	var roots []string
	if validateVersion(addOnVer) {
		addOn := s.addOnDir(addOnVer)
		if validAddOn(addOn) {
			roots = append(roots, filepath.Join(addOn, "viewer", "dist"), filepath.Join(addOn, "Update"))
		}
	}
	if _, err := os.Stat(s.mediaDir()); err == nil {
		roots = append(roots, s.mediaDir())
	}
	if validBase(base) {
		roots = append(roots, base)
	}
	return roots
}

func serveGameFile(w http.ResponseWriter, r *http.Request, roots []string) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	reqPath := path.Clean("/" + r.URL.Path)
	if reqPath == "/favicon.ico" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if reqPath == "/" {
		reqPath = "/index.html"
	}
	rel := strings.TrimPrefix(reqPath, "/")
	if rel == "" || strings.Contains(rel, "..") {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}

	for _, root := range roots {
		absRoot, err := filepath.Abs(root)
		if err != nil {
			continue
		}
		candidate := filepath.Clean(filepath.Join(absRoot, filepath.FromSlash(rel)))
		if !strings.HasPrefix(candidate, absRoot+string(filepath.Separator)) {
			continue
		}
		f, err := os.Open(candidate)
		if err != nil {
			continue
		}
		info, sErr := f.Stat()
		if sErr != nil || info.IsDir() {
			f.Close()
			continue
		}
		ext := strings.ToLower(filepath.Ext(candidate))
		if ct, ok := mimeTypes[ext]; ok {
			w.Header().Set("Content-Type", ct)
		} else if ct := mime.TypeByExtension(ext); ct != "" {
			w.Header().Set("Content-Type", ct)
		}
		cache := "no-cache"
		for _, pfx := range immutablePrefixes {
			if strings.HasPrefix(reqPath, pfx) {
				cache = "public, max-age=86400"
				break
			}
		}
		w.Header().Set("Cache-Control", cache)
		http.ServeContent(w, r, info.Name(), info.ModTime(), f)
		f.Close()
		return
	}
	http.NotFound(w, r)
}

func (s *appState) handler(appCtx context.Context) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/launcher", s.serveStartupHTML)
	mux.HandleFunc("/__unix_bridge.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = io.WriteString(w, s.buildBridgeScript())
	})
	mux.HandleFunc("/bg.jpg", func(w http.ResponseWriter, r *http.Request) {
		s.serveMediaFile(w, r, "bg/home_bg001a_memory.png", "image/png")
	})
	mux.HandleFunc("/bgm.ogg", func(w http.ResponseWriter, r *http.Request) {
		s.serveMediaFile(w, r, "bgm/bgm_sim_title.ogg", "audio/ogg")
	})
	mux.HandleFunc("/api/events", func(w http.ResponseWriter, r *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "Streaming unsupported", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")

		ch := make(chan []byte, 8)
		s.subsMu.Lock()
		s.subs[ch] = struct{}{}
		s.subsMu.Unlock()
		defer func() {
			s.subsMu.Lock()
			delete(s.subs, ch)
			s.subsMu.Unlock()
		}()

		_, _ = fmt.Fprintf(w, "data: %s\n\n", s.snapshotJSON())
		flusher.Flush()

		for {
			select {
			case <-r.Context().Done():
				return
			case msg := <-ch:
				_, _ = fmt.Fprintf(w, "data: %s\n\n", msg)
				flusher.Flush()
			}
		}
	})
	mux.HandleFunc("/api/action", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
			return
		}
		if r.Header.Get("X-Recollection-Token") != s.csrfToken {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		var req struct {
			Action string `json:"action"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req); err != nil {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}
		s.handleAction(appCtx, req.Action)
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" && !s.canPlay() {
			http.Redirect(w, r, "/launcher", http.StatusFound)
			return
		}
		serveGameFile(w, r, s.gameRoots())
	})
	return mux
}

func (s *appState) handleAction(appCtx context.Context, action string) {
	switch action {
	case "ready", "check":
		go s.checkUpdates(appCtx)
	case "choose":
		go func() {
			folder, err := chooseDirectoryNative("Select your Re:Zero viewer/public folder")
			if err != nil {
				s.mu.Lock()
				s.status = "folderError"
				s.errMsg = err.Error()
				s.mu.Unlock()
				s.broadcast(nil)
				return
			}
			located := locateBase(folder)
			s.mu.Lock()
			if located == "" {
				s.status = "folderError"
				s.errMsg = "No compatible viewer/public game files found in that folder."
			} else {
				s.state.BaseAssets = located
				s.state.BaseVersion = ""
				s.status = ""
				s.errMsg = ""
				_ = writeJSONAtomic(filepath.Join(s.dataDir, "installed.json"), s.state)
			}
			s.mu.Unlock()
			s.broadcast(nil)
		}()
	case "install":
		go s.runInstall()
	case "install-hd":
		go s.runInstallHd()
	case "cancel":
		s.mu.Lock()
		cancel := s.cancelFunc
		s.mu.Unlock()
		if cancel != nil {
			cancel()
		}
	case "play":
		s.mu.Lock()
		ok := s.canPlay() && !s.busy
		lang := s.cfg.Language
		if ok {
			s.opening = true
		}
		s.mu.Unlock()
		if ok {
			s.broadcast(nil)
			nav, _ := json.Marshal(map[string]string{
				"navigate": "/",
				"language": lang,
			})
			s.broadcast(nav)
			s.mu.Lock()
			s.opening = false
			s.mu.Unlock()
		}
	case "open-releases":
		_ = openURLExternal(releasesPageURL)
	case "toggle-music":
		s.mu.Lock()
		s.cfg.MusicMuted = !s.cfg.MusicMuted
		_ = writeJSONAtomic(filepath.Join(s.dataDir, "launcher.json"), s.cfg)
		s.mu.Unlock()
		s.broadcast(nil)
	case "lang:en", "lang:ru", "lang:ja", "lang:es", "lang:fr", "lang:pt", "lang:vi":
		s.mu.Lock()
		s.cfg.Language = strings.TrimPrefix(action, "lang:")
		_ = writeJSONAtomic(filepath.Join(s.dataDir, "launcher.json"), s.cfg)
		s.mu.Unlock()
		s.broadcast(nil)
	}
}

func main() {
	var (
		port      = flag.Int("port", defaultPort, "Local server port")
		dataDir   = flag.String("data-dir", "", "Directory for installed add-on and media")
		basePath  = flag.String("base", "", "Path to extracted viewer/public folder")
		portable  = flag.Bool("portable", false, "Store data in ./Local next to the executable")
		noOpen    = flag.Bool("no-open", false, "Do not open browser window automatically")
		appWindow = flag.Bool("app", true, "Open Chromium-based browsers in borderless app mode")
	)
	flag.Parse()

	exePath, _ := os.Executable()
	exeDir := filepath.Dir(exePath)
	resolvedDataDir := *dataDir
	if resolvedDataDir == "" {
		resolvedDataDir = defaultDataDir(*portable, exeDir)
	}

	appCtx, cancelApp := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancelApp()

	state := newAppState(resolvedDataDir, exeDir, *basePath)
	srv := &http.Server{Handler: state.handler(appCtx)}

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			fmt.Fprintf(os.Stderr, "Failed to listen on 127.0.0.1: %v\n", err)
			os.Exit(1)
		}
	}
	actualPort := ln.Addr().(*net.TCPAddr).Port
	launcherURL := fmt.Sprintf("http://127.0.0.1:%d/launcher", actualPort)
	fmt.Printf("ReCollectioN %s serving launcher at %s (data: %s)\n", launcherVersion, launcherURL, resolvedDataDir)

	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fmt.Fprintf(os.Stderr, "HTTP server error: %v\n", err)
			cancelApp()
		}
	}()

	if !*noOpen {
		launched := launchBrowserWindow(launcherURL, *appWindow, time.Now().UnixMilli())
		if launched != nil && launched.cmd != nil {
			go func() {
				_ = launched.cmd.Wait()
				if time.Now().UnixMilli()-launched.startedAt >= 3000 {
					cancelApp()
				}
			}()
		}
	}

	<-appCtx.Done()
	shutCtx, cancelShut := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelShut()
	_ = srv.Shutdown(shutCtx)
}
