package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
)

// The bank account is the example from the Finnish IBAN guidelines, and the business IDs are invented.
const (
	salon  = `{"name":"Kynsistudio Malli","businessId":"1234567-1","street":"Mallikatu 1 A","postalCode":"00100","city":"Helsinki","iban":"FI2112345600000785"}`
	renter = `{"name":"Tmi Anh Nguyễn","businessId":"7654321-2","street":"Esimerkkitie 5","postalCode":"33100","city":"Tampere","rentCents":50000,"chargesVat":true}`
)

func TestOwnerKeepsTheSalonsDetails(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":null}`)

	api.wantStatusFor(http.MethodPut, "/api/business", salon, http.StatusNoContent)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":`+salon+`}`)

	other := `{"name":"Kynsitalo Toinen","businessId":"0000019-0","street":"Toinen katu 2","postalCode":"20100","city":"Turku","iban":"GB82WEST12345698765432"}`
	api.wantStatusFor(http.MethodPut, "/api/business", other, http.StatusNoContent)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":`+other+`}`)

	// Written or pasted the way people write them. The ä is an a with a separate accent.
	typed := strings.NewReplacer("FI2112345600000785", " fi21 1234 5600 0007 85 ", "Kynsistudio Malli", " Kynsistudio\u00a0 Ma\u0308ki ").Replace(salon)
	api.wantStatusFor(http.MethodPut, "/api/business", typed, http.StatusNoContent)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK,
		`{"business":`+strings.Replace(salon, "Malli\"", "Mäki\"", 1)+`}`)
}

func TestOwnerKeepsEachRentersDetails(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Minna", "employee")
	api.addWorker("Anh", "chair_renter")
	api.addWorker("Bao", "chair_renter")
	api.wantAnswer(http.MethodGet, "/api/renters", "", http.StatusOK,
		`{"renters":[{"workerId":2,"details":null},{"workerId":3,"details":null}]}`)

	api.wantStatusFor(http.MethodPut, "/api/renters/2", renter, http.StatusNoContent)
	// A renter's business ID isn't required on an invoice.
	private := strings.NewReplacer("7654321-2", "", "50000", "65000", "true", "false").Replace(renter)
	api.wantStatusFor(http.MethodPut, "/api/renters/3", private, http.StatusNoContent)
	first := private
	api.wantAnswer(http.MethodGet, "/api/renters", "", http.StatusOK,
		`{"renters":[{"workerId":2,"details":`+renter+`},{"workerId":3,"details":`+private+`}]}`)

	private = `{"name":"Uusi Nimi","businessId":"0000019-0","street":"Toinen katu 2","postalCode":"20100","city":"Turku","rentCents":10000000,"chargesVat":false}`
	api.wantStatusFor(http.MethodPut, "/api/renters/2", private, http.StatusNoContent)
	api.wantAnswer(http.MethodGet, "/api/renters", "", http.StatusOK,
		`{"renters":[{"workerId":2,"details":`+private+`},{"workerId":3,"details":`+first+`}]}`)

	for _, id := range []string{"1", "4", "x"} {
		api.wantStatusFor(http.MethodPut, "/api/renters/"+id, renter, http.StatusNotFound)
	}
}

func TestBillingDetailsThatMakeNoSenseAreRefused(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.addWorker("Anh", "chair_renter")
	for _, test := range []struct{ path, body, old, new, field string }{
		{"/api/business", salon, "Kynsistudio Malli", " ", "name"},
		{"/api/business", salon, "Kynsistudio Malli", strings.Repeat("a", 101), "name"},
		{"/api/business", salon, "1234567-1", "1234567-8", "businessId"},
		{"/api/business", salon, "1234567-1", "12345671", "businessId"},
		{"/api/business", salon, "1234567-1", "1234567-10", "businessId"},
		{"/api/business", salon, "1234567-1", "0000000-0", "businessId"},
		// The invoice's font can't write these, or nobody could read them.
		{"/api/business", salon, "Kynsistudio Malli", "Kynnet 💅", "name"},
		{"/api/business", salon, "Kynsistudio Malli", "Ногти", "name"},
		{"/api/business", salon, "Kynsistudio Malli", "Kynsi\ufffd", "name"},
		{"/api/business", salon, "Kynsistudio Malli", ".", "name"},
		{"/api/business", salon, "1234567-1", "", "businessId"},
		// Its sum leaves 1, and no business ID is given out for that.
		{"/api/business", salon, "1234567-1", "0000006-0", "businessId"},
		{"/api/business", salon, "Mallikatu 1 A", "", "street"},
		{"/api/business", salon, "00100", "0010", "postalCode"},
		{"/api/business", salon, "Helsinki", "Hel\\u0007sinki", "city"},
		{"/api/business", salon, "FI2112345600000785", "FI2112345600000786", "iban"},
		{"/api/business", salon, "FI2112345600000785", "FI21", "iban"},
		// Their check digits are right, but a Finnish account has 18 characters.
		{"/api/business", salon, "FI2112345600000785", "FI210123456000017", "iban"},
		{"/api/business", salon, "FI2112345600000785", "FI21000123456000017", "iban"},
		{"/api/business", salon, "FI2112345600000785", "FI21123456000007Ä5", "iban"},
		{"/api/renters/1", renter, "Tmi Anh Nguyễn", "", "name"},
		{"/api/renters/1", renter, "7654321-2", "7654321-3", "businessId"},
		{"/api/renters/1", renter, "50000", "0", "rentCents"},
		{"/api/renters/1", renter, "50000", "10000001", "rentCents"},
		{"/api/renters/1", renter, "true", "null", "chargesVat"},
	} {
		body := strings.Replace(test.body, test.old, test.new, 1)
		status, answer := api.do(http.MethodPut, test.path, body)
		if status != http.StatusBadRequest || !strings.Contains(answer, `"field":"`+test.field+`"`) {
			t.Errorf("save %s: got %d %s, want 400 for %s", body, status, answer, test.field)
		}
	}
	api.wantStatusFor(http.MethodPut, "/api/business", "[]", http.StatusBadRequest)
	api.wantAnswer(http.MethodGet, "/api/business", "", http.StatusOK, `{"business":null}`)
	api.wantAnswer(http.MethodGet, "/api/renters", "", http.StatusOK, `{"renters":[{"workerId":1,"details":null}]}`)
}
