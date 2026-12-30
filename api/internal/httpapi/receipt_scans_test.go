package httpapi_test

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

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
		{"with whole numbers", `{"name":"Gel","day":"2026-12-29","total":25,"vatRate":0}`,
			`{"name":"Gel","day":"2026-12-29","amountCents":2500,"vatBasisPoints":0}`},
	} {
		t.Run(shape.name, func(t *testing.T) {
			t.Parallel()
			api := newScanningAPI(t, shape.reply)
			api.wantAnswer(http.MethodPost, scans, jpegPhoto, http.StatusOK, shape.want)
		})
	}
}
