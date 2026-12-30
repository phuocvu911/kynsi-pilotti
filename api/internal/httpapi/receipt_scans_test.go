package httpapi_test

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/httpapi"
)

const (
	scans          = "/api/receipt-scans"
	featherlessKey = "made-up-test-key"
	// The first bytes are what tells the kind of picture.
	jpegPhoto = "\xff\xd8\xff\xe0 a photo of a receipt \x00\x01"
	pngPhoto  = "\x89PNG\r\n\x1a\n a photo of a receipt"
	webpPhoto = "RIFF\x00\x00\x00\x00WEBPVP8 a photo of a receipt"

	readReceipt = `{"name":"Sokos: gel","day":"2026-12-29","total":"25.10","vatRate":"25.5"}`
)

// featherless runs handler in place of Featherless AI.
func featherless(t *testing.T, handler http.HandlerFunc) func(*httpapi.Config) {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return func(config *httpapi.Config) {
		config.FeatherlessKey = featherlessKey
		config.FeatherlessURL = server.URL + "/v1"
	}
}

// replying is a model whose reply is content.
func replying(content string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"role": "assistant", "content": content}}},
		})
	}
}

// newScanningAPI is logged in, at noon on 2026-12-30, with a model whose reply is content.
func newScanningAPI(t *testing.T, content string) *testAPI {
	t.Helper()
	return newLoggedInAPI(t, at(t, "2026-12-30T12:00:00+02:00"), featherless(t, replying(content)))
}

func TestReceiptIsRead(t *testing.T) {
	t.Parallel()
	type sent struct {
		method, path, authorization, contentType, referer, title string
		body                                                     struct {
			Model              string         `json:"model"`
			MaxTokens          int            `json:"max_tokens"`
			ChatTemplateKwargs map[string]any `json:"chat_template_kwargs"`
			ResponseFormat     any            `json:"response_format"`
			Messages           []struct {
				Role    string `json:"role"`
				Content []struct {
					Type     string `json:"type"`
					Text     string `json:"text"`
					ImageURL struct {
						URL string `json:"url"`
					} `json:"image_url"`
				} `json:"content"`
			} `json:"messages"`
		}
	}
	got := make(chan sent, 3)
	answer := replying(readReceipt)
	api := newLoggedInAPI(t, at(t, "2026-12-30T12:00:00+02:00"), featherless(t, func(w http.ResponseWriter, r *http.Request) {
		request := sent{
			method: r.Method, path: r.URL.Path, authorization: r.Header.Get("Authorization"),
			contentType: r.Header.Get("Content-Type"), referer: r.Header.Get("Referer") + r.Header.Get("HTTP-Referer"),
			title: r.Header.Get("X-Title"),
		}
		if err := json.NewDecoder(r.Body).Decode(&request.body); err != nil {
			t.Errorf("decode the request to the model: %v", err)
		}
		got <- request
		answer(w, r)
	}))

	for _, photo := range []struct{ bytes, contentType string }{
		{jpegPhoto, "image/jpeg"}, {pngPhoto, "image/png"}, {webpPhoto, "image/webp"},
	} {
		api.wantAnswer(http.MethodPost, scans, photo.bytes, http.StatusOK,
			`{"name":"Sokos: gel","day":"2026-12-29","amountCents":2510,"vatBasisPoints":2550}`)

		request := <-got
		if request.method != http.MethodPost || request.path != "/v1/chat/completions" {
			t.Errorf("sent %s %s", request.method, request.path)
		}
		if request.authorization != "Bearer "+featherlessKey || request.contentType != "application/json" {
			t.Errorf("sent Authorization %q and Content-Type %q", request.authorization, request.contentType)
		}
		if request.referer != "" || request.title != "" {
			t.Errorf("sent referer %q and title %q, want neither", request.referer, request.title)
		}
		body := request.body
		if body.Model != "meta-models/Muse-Glimmer-1.5-30B" || body.MaxTokens != 4096 ||
			body.ChatTemplateKwargs["reasoning_effort"] != "low" || body.ResponseFormat != nil {
			t.Errorf("sent %+v", body)
		}
		if len(body.Messages) != 1 || body.Messages[0].Role != "user" || len(body.Messages[0].Content) != 2 {
			t.Fatalf("sent messages %+v", body.Messages)
		}
		text, image := body.Messages[0].Content[0], body.Messages[0].Content[1]
		if text.Type != "text" || text.Text == "" {
			t.Errorf("the first part is %+v, want the question", text)
		}
		want := "data:" + photo.contentType + ";base64," + base64.StdEncoding.EncodeToString([]byte(photo.bytes))
		if image.Type != "image_url" || image.ImageURL.URL != want {
			t.Errorf("the second part is %+v, want the photo %s", image, want)
		}
	}
}

func TestReceiptIsReadFromTheShapesTheModelReplies(t *testing.T) {
	t.Parallel()
	const want = `{"name":"Sokos: gel","day":"2026-12-29","amountCents":2510,"vatBasisPoints":2550}`
	for _, shape := range []struct{ name, reply, want string }{
		{"in a code fence", "Here it is:\n```json\n" + readReceipt + "\n```\n", want},
		{"after thinking", "<think>Maybe {\"total\":\"1.00\"}?</think>\n" + readReceipt, want},
		{"after the thinking's end only", "The total is {unclear}.</think>" + readReceipt, want},
		{"with decimal commas", `{"name":"Sokos: gel","day":"2026-12-29","total":"25,10","vatRate":"25,5"}`, want},
		{"with numbers", `{"name":"Sokos: gel","day":"2026-12-29","total":25.10,"vatRate":25.5}`, want},
		{
			"with whole numbers", `{"name":"Gel","day":"2026-12-29","total":25,"vatRate":0}`,
			`{"name":"Gel","day":"2026-12-29","amountCents":2500,"vatBasisPoints":0}`,
		},
	} {
		t.Run(shape.name, func(t *testing.T) {
			t.Parallel()
			api := newScanningAPI(t, shape.reply)
			api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusOK, shape.want)
		})
	}
}

// A value that can't be trusted is left for the owner to type, and the others are kept.
func TestReceiptValueThatIsNotValidIsNull(t *testing.T) {
	t.Parallel()
	const name, day, total, rate = `"Gel"`, `"2026-12-29"`, `"25.10"`, `"25.5"`
	reply := func(name, day, total, rate string) string {
		return `{"name":` + name + `,"day":` + day + `,"total":` + total + `,"vatRate":` + rate + `}`
	}
	answer := func(name, day, amount, rate string) string {
		return `{"name":` + name + `,"day":` + day + `,"amountCents":` + amount + `,"vatBasisPoints":` + rate + `}`
	}
	noName := answer("null", day, "2510", "2550")
	noDay := answer(name, "null", "2510", "2550")
	noAmount := answer(name, day, "null", "2550")
	noRate := answer(name, day, "2510", "null")
	type bad struct{ reply, want string }
	cases := []bad{
		{reply(`""`, day, total, rate), noName},
		{reply(`" \n\t "`, day, total, rate), noName},
		{reply("null", day, total, rate), noName},
		{reply("12", day, total, rate), noName},
		{reply(`{"shop":"Gel"}`, day, total, rate), noName},
		{reply(name, `"2026-12-31"`, total, rate), noDay},
		{reply(name, `"2026-02-29"`, total, rate), noDay},
		{reply(name, `"1999-12-31"`, total, rate), noDay},
		{reply(name, `"29.12.2026"`, total, rate), noDay},
		{reply(name, "null", total, rate), noDay},
		{reply(name, "20261229", total, rate), noDay},
		{`{"name":"Gel","total":"25.10","vatRate":"25.5"}`, noDay},
		{reply(name, day, total, "null"), noRate},
		{reply(name, day, total, `"101"`), noRate},
		{reply(name, day, total, `"100.01"`), noRate},
		{reply(name, day, total, `"-1"`), noRate},
		{reply(name, day, total, `"25.555"`), noRate},
		{reply(name, day, total, `"25.5 %"`), noRate},
		{reply(name, day, total, "[25.5]"), noRate},
		{reply(name, day, total, "true"), noRate},
	}
	for _, amount := range []string{
		"null", `""`, `"."`, `".50"`, `"25."`, `"12.345"`, "12.345", `"0"`, `"0.00"`, `"-5.00"`, "-5", `"100000.01"`,
		`"18446744073709551617"`, `"1 234.50"`, `"1,234.50"`, `"1.234,50"`, `"25.10 €"`, "2.5e1", "false", `{"euros":25}`,
	} {
		cases = append(cases, bad{reply(name, day, amount, rate), noAmount})
	}
	// The limits themselves are fine.
	cases = append(cases,
		bad{reply(name, `"2000-01-01"`, `"100000.00"`, `"100"`), answer(name, `"2000-01-01"`, "10000000", "10000")},
		bad{reply(name, day, `"0.01"`, `"0"`), answer(name, day, "1", "0")})

	for _, c := range cases {
		api := newScanningAPI(t, c.reply)
		api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusOK, c.want)
	}
}

func TestReceiptNameIsOneShortLine(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ name, want string }{
		{`"  Sokos:\n\tgel \u00a0 and\u0000 pa\u200bper "`, "Sokos: gel and paper"},
		// Ö is one character but two bytes.
		{`"` + strings.Repeat("Ö", 101) + `"`, strings.Repeat("Ö", 100)},
		{`"` + strings.Repeat("a", 99) + ` bc"`, strings.Repeat("a", 99)},
	} {
		api := newScanningAPI(t, `{"name":`+c.name+`}`)
		api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusOK,
			`{"name":"`+c.want+`","day":null,"amountCents":null,"vatBasisPoints":null}`)
	}
}

func TestReceiptDayCanBeTodayInFinland(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ now, want string }{
		// Half past midnight in Finland.
		{"2026-12-30T22:30:00Z", `"2026-12-31"`},
		{"2026-12-30T21:30:00Z", "null"},
	} {
		api := newLoggedInAPI(t, at(t, c.now), featherless(t, replying(`{"name":"Gel","day":"2026-12-31"}`)))
		api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusOK,
			`{"name":"Gel","day":`+c.want+`,"amountCents":null,"vatBasisPoints":null}`)
	}
}

func TestPhotoWithNothingToReadIsRefused(t *testing.T) {
	t.Parallel()
	for _, reply := range []string{
		"", "This is not a receipt.", "<think>{\"total\":\"1.00\"}</think> I can't read it.", "} {",
		`{"total": 25.`, `["Gel"]`, "{}", "null",
		`{"name":null,"day":null,"total":null,"vatRate":null}`,
		// A rate alone is not a receipt that was read.
		`{"name":" ","day":"2027-01-01","total":"0","vatRate":"25.5"}`,
	} {
		api := newScanningAPI(t, reply)
		api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusUnprocessableEntity,
			`{"error":"nothing could be read from the photo"}`)
	}
}

func TestOnlyAPhotoIsSentToTheModel(t *testing.T) {
	t.Parallel()
	var sent atomic.Int32
	answer := replying(readReceipt)
	api := newLoggedInAPI(t, featherless(t, func(w http.ResponseWriter, r *http.Request) {
		sent.Add(1)
		answer(w, r)
	}))

	const notPhoto = `{"error":"send a JPEG, PNG or WebP photo"}`
	for _, body := range []string{"", "%PDF-1.7 a receipt", "GIF89a a receipt", "<!DOCTYPE html>", "a receipt"} {
		api.wantAnswer(http.MethodPost, scans, body, http.StatusBadRequest, notPhoto)
	}
	// What the request says it is doesn't count.
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, api.url+scans, strings.NewReader("%PDF-1.7"))
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	req.Header.Set("Content-Type", "image/jpeg")
	res, err := api.client.Do(req)
	if err != nil {
		t.Fatalf("send a PDF: %v", err)
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("a PDF sent as image/jpeg: got %d, want 400", res.StatusCode)
	}

	const limit = 4 << 20
	largest := jpegPhoto + strings.Repeat("a", limit-len(jpegPhoto))
	api.wantAnswer(http.MethodPost, scans, largest+"a", http.StatusRequestEntityTooLarge,
		`{"error":"the photo must be at most 4 MB"}`)
	if n := sent.Load(); n != 0 {
		t.Errorf("%d refused bodies were sent to the model", n)
	}
	if status, body := api.do(http.MethodPost, scans, largest); status != http.StatusOK {
		t.Errorf("a photo of 4 MB: got %d %s, want 200", status, body)
	}
}

func TestScanningIsOffWithoutAKey(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	const off = `{"error":"receipt scanning is not set up"}`
	api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusServiceUnavailable, off)
	// Said before the body is looked at.
	api.wantAnswer(http.MethodPost, scans, "", http.StatusServiceUnavailable, off)
}

func TestScanningNeedsALogin(t *testing.T) {
	t.Parallel()
	api := newAPI(t, featherless(t, func(http.ResponseWriter, *http.Request) {
		t.Error("the model was asked without a login")
	}))
	api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusUnauthorized, `{"error":"log in first"}`)
}

const modelFailed = `{"error":"the photo could not be read now; try again"}`

// Never 401: the app would take it as the end of the owner's login.
func TestFailureOfTheModelIsABadGateway(t *testing.T) {
	t.Parallel()
	failing := func(status int, body string) http.HandlerFunc {
		return func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(status)
			_, _ = io.WriteString(w, body)
		}
	}
	for name, handler := range map[string]http.HandlerFunc{
		"401":         failing(http.StatusUnauthorized, `{"error":{"code":"invalid_api_key","message":"no"}}`),
		"403":         failing(http.StatusForbidden, ""),
		"429":         failing(http.StatusTooManyRequests, `{"error":{"type":"rate_limit","code":429}}`),
		"500":         failing(http.StatusInternalServerError, "<html>broken</html>"),
		"201":         failing(http.StatusCreated, `{"choices":[{"message":{"content":"{\"name\":\"Gel\"}"}}]}`),
		"broken JSON": failing(http.StatusOK, `{"choices":[`),
		"no choices":  failing(http.StatusOK, `{"choices":[]}`),
		"over 1 MB":   failing(http.StatusOK, strings.Repeat(" ", 1<<20)+`{"choices":[{"message":{"content":"{\"name\":\"Gel\"}"}}]}`),
		"cut off":     func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) },
		"moved":       failing(http.StatusTemporaryRedirect, ""),
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			api := newLoggedInAPI(t, featherless(t, handler))
			api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusBadGateway, modelFailed)
		})
	}
}

// The key must not be sent on to wherever an answer points.
func TestRedirectOfTheModelIsNotFollowed(t *testing.T) {
	t.Parallel()
	elsewhere := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("the redirect was followed")
	}))
	t.Cleanup(elsewhere.Close)
	api := newLoggedInAPI(t, featherless(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL, http.StatusTemporaryRedirect)
	}))
	api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusBadGateway, modelFailed)
}

func TestModelThatCannotBeReachedIsABadGateway(t *testing.T) {
	t.Parallel()
	gone := httptest.NewServer(http.NotFoundHandler())
	gone.Close()
	api := newLoggedInAPI(t, func(config *httpapi.Config) {
		config.FeatherlessKey = featherlessKey
		config.FeatherlessURL = gone.URL
	})
	api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusBadGateway, modelFailed)
}

// The upload and the model take longer than the server gives other requests.
func TestSlowScanOutlastsTheServersTimeouts(t *testing.T) {
	t.Parallel()
	const serverTimeout = 500 * time.Millisecond
	answer := replying(readReceipt)
	config := httpapi.Config{JWTSecret: jwtSecret}
	at(t, "2026-12-30T12:00:00+02:00")(&config)
	featherless(t, func(w http.ResponseWriter, r *http.Request) {
		// Read first, so that the server notices if the request is given up.
		_, _ = io.Copy(io.Discard, r.Body)
		select {
		case <-time.After(3 * serverTimeout):
			answer(w, r)
		case <-r.Context().Done():
		}
	})(&config)
	// Logging in is slow on purpose, so it is done on a server without the timeouts.
	api := newLoggedInAPI(t, at(t, "2026-12-30T12:00:00+02:00"))
	server := httptest.NewUnstartedServer(httpapi.New(api.pool, config))
	server.Config.ReadTimeout = serverTimeout
	server.Config.WriteTimeout = serverTimeout
	server.StartTLS()
	t.Cleanup(server.Close)
	// The browser sends its cookies to any port of the same host.
	api.url = server.URL

	// The rest of the photo arrives after the server's read timeout.
	body, upload := io.Pipe()
	go func() {
		_, _ = io.WriteString(upload, jpegPhoto[:4])
		time.Sleep(3 * serverTimeout)
		_, _ = io.WriteString(upload, jpegPhoto[4:])
		_ = upload.Close()
	}()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, api.url+scans, body)
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	res, err := api.client.Do(req)
	if err != nil {
		t.Fatalf("send a photo slowly: %v", err)
	}
	defer func() { _ = res.Body.Close() }()
	got, err := io.ReadAll(res.Body)
	const want = `{"name":"Sokos: gel","day":"2026-12-29","amountCents":2510,"vatBasisPoints":2550}`
	if err != nil || res.StatusCode != http.StatusOK || strings.TrimSpace(string(got)) != want {
		t.Errorf("got %d %s %v, want 200 %s", res.StatusCode, got, err, want)
	}
}

// A reply that ran out of tokens may show a draft as if it were the answer.
func TestReplyThatWasCutOff(t *testing.T) {
	t.Parallel()
	for _, content := range []string{
		"", "<think>The receipt says", `{"name":"Gel","total":`, readReceipt,
		`<think>A first guess: {"name":"Gel","total":"1.00"} but the receipt`,
		`A first guess: {"name":"Gel","total":"1.00"} but the receipt`,
	} {
		api := newLoggedInAPI(t, featherless(t, func(w http.ResponseWriter, _ *http.Request) {
			_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{
				"finish_reason": "length", "message": map[string]any{"content": content},
			}}})
		}))
		api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusBadGateway, modelFailed)
	}
}

// Thinking that never ended is not an answer, even if the model stopped by itself.
func TestThinkingThatDidNotEndIsNotAnAnswer(t *testing.T) {
	t.Parallel()
	for _, reply := range []string{
		`<think>A first guess: {"name":"Gel","total":"1.00"} but the receipt`,
		`<think>Hm.</think> <think>{"name":"Gel","total":"1.00"}`,
	} {
		api := newScanningAPI(t, reply)
		api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusUnprocessableEntity,
			`{"error":"nothing could be read from the photo"}`)
	}
}

// serveScans is a second server for a logged-in owner, with every request passing
// through wrap.
func serveScans(t *testing.T, wrap func(http.Handler) http.Handler, model http.HandlerFunc) *testAPI {
	t.Helper()
	api := newLoggedInAPI(t)
	config := httpapi.Config{JWTSecret: jwtSecret}
	featherless(t, model)(&config)
	server := httptest.NewTLSServer(wrap(httpapi.New(api.pool, config)))
	t.Cleanup(server.Close)
	// The browser sends its cookies to any port of the same host.
	api.url = server.URL
	return api
}

// deadlines notes the last deadlines that a handler set on its connection.
type deadlines struct {
	http.ResponseWriter
	mu                      sync.Mutex
	read, write, writeSetAt time.Time
}

func (d *deadlines) SetReadDeadline(deadline time.Time) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.read = deadline
	return http.NewResponseController(d.ResponseWriter).SetReadDeadline(deadline)
}

func (d *deadlines) SetWriteDeadline(deadline time.Time) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.write, d.writeSetAt = deadline, time.Now()
	return http.NewResponseController(d.ResponseWriter).SetWriteDeadline(deadline)
}

// A slow upload must not take away from the time that the model has.
func TestUploadAndModelHaveTimesOfTheirOwn(t *testing.T) {
	t.Parallel()
	noted := &deadlines{}
	var started time.Time
	asked := make(chan time.Time, 1)
	answer := replying(readReceipt)
	api := serveScans(t, func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			noted.ResponseWriter, started = w, time.Now()
			next.ServeHTTP(noted, r)
		})
	}, func(w http.ResponseWriter, r *http.Request) {
		asked <- time.Now()
		answer(w, r)
	})

	body, upload := io.Pipe()
	uploaded := make(chan time.Time, 1)
	go func() {
		_, _ = io.WriteString(upload, jpegPhoto[:4])
		time.Sleep(time.Second)
		uploaded <- time.Now()
		_, _ = io.WriteString(upload, jpegPhoto[4:])
		_ = upload.Close()
	}()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, api.url+scans, body)
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	res, err := api.client.Do(req)
	if err != nil {
		t.Fatalf("send the photo: %v", err)
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("got %d, want 200", res.StatusCode)
	}

	noted.mu.Lock()
	defer noted.mu.Unlock()
	if d := noted.read.Sub(started); d < 29*time.Second || d > 31*time.Second {
		t.Errorf("the photo has %v to arrive, want 30s", d)
	}
	if noted.writeSetAt.Before(<-uploaded) {
		t.Errorf("the time to answer was not set again after the photo arrived")
	}
	// The model has 45 seconds.
	if d := noted.write.Sub(<-asked); d < 50*time.Second {
		t.Errorf("%v to answer after asking the model, want its 45s and some to spare", d)
	}
}

func TestPhotoThatDoesNotArriveIsNotCalledTheWrongKind(t *testing.T) {
	t.Parallel()
	config := httpapi.Config{JWTSecret: jwtSecret}
	featherless(t, func(http.ResponseWriter, *http.Request) { t.Error("half a photo was sent to the model") })(&config)
	api := newLoggedInAPI(t)
	server := httptest.NewServer(httpapi.New(api.pool, config))
	t.Cleanup(server.Close)

	connection, err := (&net.Dialer{}).DialContext(t.Context(), "tcp", server.Listener.Addr().String())
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { _ = connection.Close() })
	// One piece of the photo, and then nonsense where the next should start.
	_, err = fmt.Fprintf(connection, "POST %s HTTP/1.1\r\nHost: test\r\nCookie: access_token=%s\r\n"+
		"Transfer-Encoding: chunked\r\n\r\n4\r\n%s\r\nnonsense\r\n", scans, api.cookie("access_token").Value, jpegPhoto[:4])
	if err != nil {
		t.Fatalf("send: %v", err)
	}
	res, err := http.ReadResponse(bufio.NewReader(connection), nil)
	if err != nil {
		t.Fatalf("read the answer: %v", err)
	}
	defer func() { _ = res.Body.Close() }()
	got, err := io.ReadAll(res.Body)
	const want = `{"error":"the photo did not arrive; try again"}`
	if err != nil || res.StatusCode != http.StatusBadRequest || strings.TrimSpace(string(got)) != want {
		t.Errorf("got %d %s %v, want 400 %s", res.StatusCode, got, err, want)
	}
}

// captureLog collects what is logged. Only a test that is not parallel can use
// it: the log is the whole program's.
func captureLog(t *testing.T) func() string {
	t.Helper()
	var mu sync.Mutex
	var logged strings.Builder
	before := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(writerFunc(func(p []byte) (int, error) {
		mu.Lock()
		defer mu.Unlock()
		return logged.Write(p)
	}), &slog.HandlerOptions{
		Level: slog.LevelDebug,
		// The time's digits could look like an amount.
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	})))
	t.Cleanup(func() { slog.SetDefault(before) })
	return func() string {
		mu.Lock()
		defer mu.Unlock()
		return logged.String()
	}
}

type writerFunc func([]byte) (int, error)

func (f writerFunc) Write(p []byte) (int, error) { return f(p) }

//nolint:paralleltest // It reads the program's log.
func TestAbandonedScanStopsTheModelAndIsNotAnError(t *testing.T) {
	log := captureLog(t)
	asked, cancelled, handled := make(chan struct{}), make(chan bool, 1), make(chan struct{})
	api := serveScans(t, func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r)
			close(handled)
		})
	}, func(_ http.ResponseWriter, r *http.Request) {
		// Read first, so that the server notices if the request is given up.
		_, _ = io.Copy(io.Discard, r.Body)
		close(asked)
		select {
		case <-r.Context().Done():
			cancelled <- true
		case <-time.After(5 * time.Second):
			cancelled <- false
		}
	})

	ctx, leave := context.WithCancel(t.Context())
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, api.url+scans, strings.NewReader(jpegPhoto))
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	go func() {
		<-asked
		leave()
	}()
	if res, err := api.client.Do(req); err == nil {
		_ = res.Body.Close()
		t.Fatalf("got %d, want the request to be given up", res.StatusCode)
	}
	if !<-cancelled {
		t.Error("the model was still asked after the client left")
	}
	<-handled
	if logged := log(); strings.Contains(logged, "level=ERROR") {
		t.Errorf("an abandoned scan was logged as an error:\n%s", logged)
	}
}

// The photo, the key and what is on the receipt stay out of the log, whatever
// Featherless repeats back.
//
//nolint:paralleltest // It reads the program's log.
func TestLogHoldsNoKeyPhotoOrReceipt(t *testing.T) {
	log := captureLog(t)
	photo := base64.StdEncoding.EncodeToString([]byte(jpegPhoto))
	const shop = "SentinelShop"
	// What Featherless could repeat back.
	echo := "SentinelText " + shop + " " + featherlessKey + " " + photo
	completion := func(finishReason, content string) string {
		data, err := json.Marshal(map[string]any{"choices": []any{map[string]any{
			"finish_reason": finishReason, "message": map[string]any{"content": content},
		}}})
		if err != nil {
			t.Fatalf("encode: %v", err)
		}
		return string(data)
	}
	named := `{"name":"` + shop + `","total":"25.10","note":"` + echo + `"}`
	for _, c := range []struct {
		status int
		body   string
		want   int
	}{
		{500, `{"error":{"message":"` + echo + `","code":"` + echo + `","type":"` + echo + `"}}`, 502},
		{400, echo, 502},
		{200, echo, 502},
		{200, `{"choices":[{"message":{"content":["` + echo + `"]}}]}`, 502},
		{200, completion("length", named), 502},
		{200, completion("stop", echo), 422},
		{200, completion("stop", named), 200},
	} {
		api := newLoggedInAPI(t, featherless(t, func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(c.status)
			_, _ = io.WriteString(w, c.body)
		}))
		if status, body := api.do(http.MethodPost, scans, jpegPhoto); status != c.want {
			t.Errorf("Featherless answered %d %s: got %d %s, want %d", c.status, c.body, status, body, c.want)
		}
	}
	logged := log()
	// The failures are there, so the log was captured.
	if !strings.Contains(logged, "status=500") {
		t.Fatalf("the failure is not in the log:\n%s", logged)
	}
	for _, secret := range []string{"SentinelText", shop, featherlessKey, photo, jpegPhoto[4:], "25.10", "2510"} {
		if strings.Contains(logged, secret) {
			t.Errorf("the log holds %q:\n%s", secret, logged)
		}
	}
}
