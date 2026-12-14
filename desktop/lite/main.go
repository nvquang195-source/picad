// PiCAD cho Windows – bản gọn. Tác giả: Nguyễn Văn Quang.
//
// Một file PiCAD.exe chứa sẵn toàn bộ giao diện web (thư mục web/, nhúng lúc build).
// Khi chạy: mở máy chủ nội bộ 127.0.0.1 (không ra mạng) rồi mở cửa sổ ứng dụng
// bằng Microsoft Edge (có sẵn trên Windows 10/11) hoặc Chrome ở chế độ --app.
// File .dwg/.dxf truyền vào (Mở bằng → PiCAD) được gửi sang cửa sổ qua /__desktop/events.
package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed web
var webFS embed.FS

// Cổng cố định để dữ liệu trong app (file gần đây, cài đặt) được giữ giữa các lần mở.
const port = 51730

type pendingFile struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	path string
}

var (
	mu       sync.Mutex
	files    = map[int]*pendingFile{}
	queue    []*pendingFile
	nextID   = 1
	clients  = map[chan struct{}]bool{}
	lastSeen = time.Now()
	everConn = false
)

func addFile(p string) {
	abs, err := filepath.Abs(p)
	if err != nil {
		return
	}
	if st, err := os.Stat(abs); err != nil || st.IsDir() {
		return
	}
	mu.Lock()
	f := &pendingFile{ID: nextID, Name: filepath.Base(abs), path: abs}
	nextID++
	files[f.ID] = f
	queue = append(queue, f)
	for c := range clients {
		select {
		case c <- struct{}{}:
		default:
		}
	}
	mu.Unlock()
}

func argFiles(args []string) []string {
	var out []string
	for _, a := range args {
		l := strings.ToLower(a)
		if strings.HasSuffix(l, ".dwg") || strings.HasSuffix(l, ".dxf") {
			out = append(out, a)
		}
	}
	return out
}

func localOnly(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		if host != "127.0.0.1" && host != "::1" {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		h.ServeHTTP(w, r)
	})
}

func main() {
	base := fmt.Sprintf("http://127.0.0.1:%d/", port)
	paths := argFiles(os.Args[1:])

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		// PiCAD đang chạy: chuyển file sang cửa sổ cũ (hoặc mở thêm cửa sổ) rồi thoát
		if len(paths) > 0 {
			for _, p := range paths {
				abs, _ := filepath.Abs(p)
				http.PostForm(base+"__desktop/open", url.Values{"path": {abs}})
			}
		} else {
			openWindow(base)
		}
		return
	}
	for _, p := range paths {
		addFile(p)
	}

	sub, _ := fs.Sub(webFS, "web")
	mux := http.NewServeMux()
	static := http.FileServer(http.FS(sub))
	mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		if strings.HasSuffix(r.URL.Path, ".wasm") {
			w.Header().Set("Content-Type", "application/wasm")
		}
		static.ServeHTTP(w, r)
	}))
	// cửa sổ app giữ kết nối này; khi đóng hết cửa sổ, PiCAD tự thoát
	mux.HandleFunc("/__desktop/events", func(w http.ResponseWriter, r *http.Request) {
		fl, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "no stream", 500)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		c := make(chan struct{}, 1)
		mu.Lock()
		clients[c] = true
		everConn = true
		mu.Unlock()
		defer func() {
			mu.Lock()
			delete(clients, c)
			lastSeen = time.Now()
			mu.Unlock()
		}()
		fmt.Fprint(w, ": ok\n\n")
		fl.Flush()
		send := func() {
			mu.Lock()
			q := queue
			queue = nil
			mu.Unlock()
			for _, f := range q {
				b, _ := json.Marshal(f)
				fmt.Fprintf(w, "event: file\ndata: %s\n\n", b)
			}
			fl.Flush()
		}
		send()
		tick := time.NewTicker(20 * time.Second)
		defer tick.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-c:
				send()
			case <-tick.C:
				fmt.Fprint(w, ": ping\n\n")
				fl.Flush()
			}
		}
	})
	mux.HandleFunc("/__desktop/file/", func(w http.ResponseWriter, r *http.Request) {
		var id int
		fmt.Sscanf(strings.TrimPrefix(r.URL.Path, "/__desktop/file/"), "%d", &id)
		mu.Lock()
		f := files[id]
		delete(files, id)
		mu.Unlock()
		if f == nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		http.ServeFile(w, r, f.path)
	})
	mux.HandleFunc("/__desktop/open", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method", 405)
			return
		}
		p := r.FormValue("path")
		mu.Lock()
		n := len(clients)
		mu.Unlock()
		addFile(p)
		if n == 0 {
			go openWindow(base)
		}
		w.WriteHeader(204)
	})

	srv := &http.Server{Handler: localOnly(mux)}
	go srv.Serve(ln)
	openWindow(base)

	// tự thoát khi không còn cửa sổ nào (sau 15 giây), hoặc nếu cửa sổ không mở được sau 2 phút
	start := time.Now()
	for {
		time.Sleep(3 * time.Second)
		mu.Lock()
		n, ever, seen := len(clients), everConn, lastSeen
		mu.Unlock()
		if n == 0 && ((ever && time.Since(seen) > 15*time.Second) || (!ever && time.Since(start) > 2*time.Minute)) {
			return
		}
	}
}

func browserCandidates() []string {
	if runtime.GOOS != "windows" {
		if p := os.Getenv("PICAD_BROWSER"); p != "" {
			return []string{p}
		}
		return []string{"/usr/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/microsoft-edge"}
	}
	var out []string
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		d := os.Getenv(env)
		if d == "" {
			continue
		}
		out = append(out,
			filepath.Join(d, `Microsoft\Edge\Application\msedge.exe`),
			filepath.Join(d, `Google\Chrome\Application\chrome.exe`),
		)
	}
	return out
}

func profileDir() string {
	d, err := os.UserCacheDir() // %LOCALAPPDATA% trên Windows
	if err != nil {
		d = os.TempDir()
	}
	return filepath.Join(d, "PiCAD", "profile")
}

func openWindow(u string) {
	for _, b := range browserCandidates() {
		if _, err := os.Stat(b); err != nil {
			continue
		}
		cmd := exec.Command(b,
			"--app="+u,
			"--user-data-dir="+profileDir(),
			"--window-size=1360,860",
			"--no-first-run", "--no-default-browser-check",
			"--disable-features=Translate",
		)
		if cmd.Start() == nil {
			go cmd.Wait()
			return
		}
	}
	// không có Edge/Chrome: mở bằng trình duyệt mặc định
	if runtime.GOOS == "windows" {
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	} else {
		exec.Command("xdg-open", u).Start()
	}
}
