package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

type launchedBrowser struct {
	cmd       *exec.Cmd
	startedAt int64
}

func isSteamDeckGameMode() bool {
	return os.Getenv("SteamDeck") == "1" || os.Getenv("GAMESCOPE_WAYLAND_DISPLAY") != ""
}

func findExecutable(candidates []string) string {
	for _, name := range candidates {
		if path, err := exec.LookPath(name); err == nil {
			return path
		}
	}
	return ""
}

func flatpakInstalled(appID string) bool {
	if _, err := exec.LookPath("flatpak"); err != nil {
		return false
	}
	return exec.Command("flatpak", "info", appID).Run() == nil
}

func chooseDirectoryNative(prompt string) (string, error) {
	switch runtime.GOOS {
	case "darwin":
		script := fmt.Sprintf(`POSIX path of (choose folder with prompt %q)`, prompt)
		out, err := exec.Command("osascript", "-e", script).Output()
		if err != nil {
			return "", fmt.Errorf("folder selection cancelled or unavailable")
		}
		return strings.TrimSpace(string(out)), nil
	case "linux":
		if path, err := exec.LookPath("zenity"); err == nil {
			out, err := exec.Command(path, "--file-selection", "--directory", "--title="+prompt).Output()
			if err != nil {
				return "", fmt.Errorf("folder selection cancelled")
			}
			return strings.TrimSpace(string(out)), nil
		}
		if path, err := exec.LookPath("kdialog"); err == nil {
			out, err := exec.Command(path, "--getexistingdirectory", ".", "--title", prompt).Output()
			if err != nil {
				return "", fmt.Errorf("folder selection cancelled")
			}
			return strings.TrimSpace(string(out)), nil
		}
		return "", fmt.Errorf("install zenity or kdialog to pick folders graphically, or launch with --base /path/to/viewer/public")
	default:
		return "", fmt.Errorf("graphical folder picker not available on this OS; pass --base /path/to/viewer/public")
	}
}

func openURLExternal(target string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", target).Start()
	case "linux":
		return exec.Command("xdg-open", target).Start()
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", target).Start()
	default:
		return fmt.Errorf("cannot open browser automatically on %s", runtime.GOOS)
	}
}

func launchBrowserWindow(targetURL string, appMode bool, nowMillis int64) *launchedBrowser {
	startDetached := func(bin string, args ...string) *launchedBrowser {
		cmd := exec.Command(bin, args...)
		cmd.Stdout = nil
		cmd.Stderr = nil
		if err := cmd.Start(); err != nil {
			return nil
		}
		return &launchedBrowser{cmd: cmd, startedAt: nowMillis}
	}

	deck := isSteamDeckGameMode()
	switch runtime.GOOS {
	case "darwin":
		home, _ := os.UserHomeDir()
		appRoots := []string{"/Applications", filepath.Join(home, "Applications")}
		chromes := []string{
			"Google Chrome.app/Contents/MacOS/Google Chrome",
			"Chromium.app/Contents/MacOS/Chromium",
			"Brave Browser.app/Contents/MacOS/Brave Browser",
			"Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
		}
		for _, root := range appRoots {
			for _, rel := range chromes {
				full := filepath.Join(root, rel)
				if info, err := os.Stat(full); err == nil && !info.IsDir() {
					args := []string{"--new-window", targetURL}
					if appMode {
						args = []string{"--app=" + targetURL, "--new-window"}
					}
					return startDetached(full, args...)
				}
			}
		}
		for _, root := range appRoots {
			ff := filepath.Join(root, "Firefox.app/Contents/MacOS/firefox")
			if info, err := os.Stat(ff); err == nil && !info.IsDir() {
				return startDetached(ff, "-new-window", targetURL)
			}
		}
		_ = exec.Command("open", targetURL).Start()
		return nil

	case "linux":
		chromiumArgs := func(url string) []string {
			args := []string{"--new-window", url}
			if appMode || deck {
				args = []string{"--app=" + url, "--new-window"}
			}
			if deck {
				args = append(args, "--start-fullscreen")
			}
			return args
		}
		if bin := findExecutable([]string{
			"google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
			"brave-browser", "microsoft-edge", "microsoft-edge-stable",
		}); bin != "" {
			return startDetached(bin, chromiumArgs(targetURL)...)
		}
		flatpakChromes := []string{
			"com.google.Chrome", "org.chromium.Chromium",
			"com.brave.Browser", "com.microsoft.Edge",
		}
		for _, id := range flatpakChromes {
			if flatpakInstalled(id) {
				args := append([]string{"run", id}, chromiumArgs(targetURL)...)
				return startDetached("flatpak", args...)
			}
		}
		if ff := findExecutable([]string{"firefox", "firefox-esr"}); ff != "" {
			args := []string{"-new-window", targetURL}
			if deck {
				args = append(args, "-kiosk")
			}
			return startDetached(ff, args...)
		}
		if flatpakInstalled("org.mozilla.firefox") {
			return startDetached("flatpak", "run", "org.mozilla.firefox", "-new-window", targetURL)
		}
		_ = exec.Command("xdg-open", targetURL).Start()
		return nil

	case "windows":
		if bin := findExecutable([]string{"msedge", "chrome"}); bin != "" {
			if appMode {
				return startDetached(bin, "--app="+targetURL, "--new-window")
			}
			return startDetached(bin, targetURL)
		}
		_ = openURLExternal(targetURL)
		return nil
	default:
		return nil
	}
}
