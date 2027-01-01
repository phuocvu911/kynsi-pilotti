package httpapi_test

import (
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const (
	supplier1 = "/api/suppliers/" + supplier1ID
	supplier2 = "/api/suppliers/" + supplier2ID
	supplier3 = "/api/suppliers/" + supplier3ID
)

// terms is the shipping terms of the suppliers in tests, without their name.
const terms = `"leadTimeDays":3,"freeShippingCents":15000,"shippingFeeCents":990,"termsCheckedOn":"2026-12-01"`

func supplierBody(name string) string {
	return `{"name":"` + name + `",` + terms + `}`
}

func listed(id, name string) string {
	return `{"id":"` + id + `","name":"` + name + `",` + terms + `}`
}

func (a *testAPI) saveSupplier(path, body string) {
	a.t.Helper()
	a.wantAnswer(http.MethodPut, path, body, http.StatusNoContent, "")
}

func (a *testAPI) wantSuppliers(want string) {
	a.t.Helper()
	a.wantAnswer(http.MethodGet, "/api/suppliers", "", http.StatusOK, want)
}

// A fixed day, after the terms were checked.
const supplierNow = "2027-01-02T10:00:00+02:00"

func TestSuppliersAreStoredAndListedByName(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.wantSuppliers(`{"suppliers":[]}`)

	// In Finnish, ä comes after z, and capital letters don't come first.
	api.saveSupplier(supplier1, supplierBody("Äly"))
	api.saveSupplier(supplier2, supplierBody("zinc"))
	api.saveSupplier(supplier3, `{"name":" Brush ","leadTimeDays":0,"freeShippingCents":null,"shippingFeeCents":0,"termsCheckedOn":"2027-01-02"}`)

	api.wantSuppliers(`{"suppliers":[` +
		`{"id":"` + supplier3ID + `","name":"Brush","leadTimeDays":0,"freeShippingCents":null,"shippingFeeCents":0,"termsCheckedOn":"2027-01-02"},` +
		listed(supplier2ID, "zinc") + `,` + listed(supplier1ID, "Äly") + `]}`)
}

func TestSavingASupplierAgainReplacesIt(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.saveSupplier(supplier1, supplierBody("Tukku"))

	// Free shipping may be left out.
	const changed = `{"name":"Iso Tukku","leadTimeDays":5,"shippingFeeCents":1290,"termsCheckedOn":"2027-01-01"}`
	api.saveSupplier(supplier1, changed)
	// Sending it again after a lost answer must change nothing.
	api.saveSupplier(supplier1, changed)

	api.wantSuppliers(`{"suppliers":[{"id":"` + supplier1ID +
		`","name":"Iso Tukku","leadTimeDays":5,"freeShippingCents":null,"shippingFeeCents":1290,"termsCheckedOn":"2027-01-01"}]}`)
}

func TestSuppliersNeedALogin(t *testing.T) {
	t.Parallel()
	api := newAPI(t)
	api.wantStatus(http.MethodGet, "/api/suppliers", http.StatusUnauthorized)
	api.wantStatusFor(http.MethodPut, supplier1, supplierBody("Tukku"), http.StatusUnauthorized)
	api.wantStatus(http.MethodDelete, supplier1, http.StatusUnauthorized)
}

// wantSupplierRefused checks that each body is answered 400 with the same error, and stores nothing.
func (a *testAPI) wantSupplierRefused(message string, bodies ...string) {
	a.t.Helper()
	for _, body := range bodies {
		a.wantAnswer(http.MethodPut, supplier1, body, http.StatusBadRequest, `{"error":"`+message+`"}`)
	}
	a.wantSuppliers(`{"suppliers":[]}`)
}

// with is a supplier's body with one field written as given, or left out when it is empty.
func with(field, value string) string {
	fields := []string{`"name":"Tukku"`}
	for _, f := range strings.Split(terms, ",") {
		fields = append(fields, f)
	}
	for i, f := range fields {
		if strings.HasPrefix(f, `"`+field+`":`) {
			if value == "" {
				fields = append(fields[:i], fields[i+1:]...)
			} else {
				fields[i] = `"` + field + `":` + value
			}
			break
		}
	}
	return `{` + strings.Join(fields, ",") + `}`
}

func TestSupplierNameIsOneToAHundredVisibleCharacters(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	const message = "the name must be 1 to 100 visible characters"
	api.wantSupplierRefused(message, with("name", ""), with("name", "null"), with("name", `""`), with("name", `"   "`),
		with("name", `"Tu\nkku"`), with("name", `"Tu\u0000"`), with("name", `"`+strings.Repeat("a", 101)+`"`))
	// Ö is one character but two bytes. The spaces don't count.
	api.saveSupplier(supplier1, with("name", `" `+strings.Repeat("Ö", 100)+` "`))
	api.wantSuppliers(`{"suppliers":[` + listed(supplier1ID, strings.Repeat("Ö", 100)) + `]}`)
}

func TestSupplierTermsHaveLimits(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	// A missing number must not be saved as 0.
	api.wantSupplierRefused("the lead time must be 0 to 365 days",
		with("leadTimeDays", ""), with("leadTimeDays", "null"), with("leadTimeDays", "-1"), with("leadTimeDays", "366"))
	api.wantSupplierRefused("the shipping fee must be 0 to 10000000 cents",
		with("shippingFeeCents", ""), with("shippingFeeCents", "null"), with("shippingFeeCents", "-1"),
		with("shippingFeeCents", "10000001"))
	api.wantSupplierRefused("the free shipping limit must be 1 to 10000000 cents, or empty",
		with("freeShippingCents", "0"), with("freeShippingCents", "-1"), with("freeShippingCents", "10000001"))
	api.wantSupplierRefused("send name, leadTimeDays, freeShippingCents, shippingFeeCents and termsCheckedOn as JSON",
		`{"name":`, `[]`, with("leadTimeDays", "1.5"), with("shippingFeeCents", `"1"`),
		with("name", `"`+strings.Repeat("a", 20_000)+`"`))

	for _, edge := range []struct{ lead, free, fee string }{
		{"0", "1", "0"},
		{"365", "10000000", "10000000"},
	} {
		body := `{"name":"Tukku","leadTimeDays":` + edge.lead + `,"freeShippingCents":` + edge.free +
			`,"shippingFeeCents":` + edge.fee + `,"termsCheckedOn":"2026-12-01"}`
		api.saveSupplier(supplier1, body)
		api.wantSuppliers(`{"suppliers":[{"id":"` + supplier1ID + `",` + body[1:] + `]}`)
	}
}

func TestTermsWereCheckedNoLaterThanTodayInFinland(t *testing.T) {
	t.Parallel()
	// Still 1 January in UTC, but already the 2nd in Finland.
	api := newLoggedInAPI(t, at(t, "2027-01-01T22:30:00Z"))
	api.wantSupplierRefused("write the day as YYYY-MM-DD",
		with("termsCheckedOn", ""), with("termsCheckedOn", "null"), with("termsCheckedOn", `""`),
		with("termsCheckedOn", `"2026-02-30"`), with("termsCheckedOn", `"1.1.2027"`))
	api.wantSupplierRefused("the terms must be checked on a day from 2000-01-01 to today",
		with("termsCheckedOn", `"1999-12-31"`), with("termsCheckedOn", `"2027-01-03"`))

	api.saveSupplier(supplier1, with("termsCheckedOn", `"2000-01-01"`))
	api.saveSupplier(supplier1, with("termsCheckedOn", `"2027-01-02"`))
}

func TestSupplierIDThatIsNoUUIDIsNotFound(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.wantAnswer(http.MethodPut, "/api/suppliers/1", supplierBody("Tukku"), http.StatusNotFound,
		`{"error":"there is no such supplier"}`)
	api.wantSuppliers(`{"suppliers":[]}`)
}

func TestSupplierNameIsUsedOnlyOnce(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	const taken = `{"error":"there is already a supplier with that name"}`
	api.saveSupplier(supplier1, supplierBody("Äänetön tukku"))
	api.saveSupplier(supplier2, supplierBody("Brush"))

	// A new supplier, and a new name for an old one.
	api.wantAnswer(http.MethodPut, supplier3, supplierBody(" ÄÄNETÖN TUKKU "), http.StatusConflict, taken)
	api.wantAnswer(http.MethodPut, supplier2, supplierBody("äänetön Tukku"), http.StatusConflict, taken)
	// A supplier keeps its own name, in other letters too.
	api.saveSupplier(supplier1, supplierBody("ÄÄNETÖN tukku"))

	api.wantSuppliers(`{"suppliers":[` + listed(supplier2ID, "Brush") + `,` + listed(supplier1ID, "ÄÄNETÖN tukku") + `]}`)
}

func TestNewSuppliersWithOneNameSentAtOnceAreStoredOnce(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	for round := range 10 {
		body := supplierBody("Tukku " + strconv.Itoa(round))
		statuses := api.atOnce(2, func(i int) (string, string) {
			return "/api/suppliers/5a0b1e00-0000-4000-8000-00000001" + strconv.Itoa(10+round) + strconv.Itoa(10+i), body
		})
		slices.Sort(statuses)
		if !slices.Equal(statuses, []int{http.StatusNoContent, http.StatusConflict}) {
			t.Errorf("round %d: got %v, want one stored and one refused", round, statuses)
		}
	}
}

// The app may send a supplier again before the first answer has arrived.
func TestOneNewSupplierSentManyTimesAtOnceIsStored(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	for round := range 30 {
		path := "/api/suppliers/5a0b1e00-0000-4000-8000-0000000002" + strconv.Itoa(10+round)
		statuses := api.atOnce(4, func(int) (string, string) { return path, supplierBody("Tukku " + strconv.Itoa(round)) })
		if !slices.Equal(statuses, slices.Repeat([]int{http.StatusNoContent}, 4)) {
			t.Errorf("round %d: got %v, want 204 for all", round, statuses)
		}
	}
}

func TestSupplierIsDeleted(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t, at(t, supplierNow))
	api.saveSupplier(supplier1, supplierBody("Tukku"))
	api.saveSupplier(supplier2, supplierBody("Brush"))

	api.wantAnswer(http.MethodDelete, supplier1, "", http.StatusNoContent, "")
	const noSupplier = `{"error":"there is no such supplier"}`
	api.wantAnswer(http.MethodDelete, supplier1, "", http.StatusNotFound, noSupplier)
	api.wantAnswer(http.MethodDelete, "/api/suppliers/1", "", http.StatusNotFound, noSupplier)
	api.wantSuppliers(`{"suppliers":[` + listed(supplier2ID, "Brush") + `]}`)

	// Its name is free again.
	api.saveSupplier(supplier3, supplierBody("tukku"))
}
