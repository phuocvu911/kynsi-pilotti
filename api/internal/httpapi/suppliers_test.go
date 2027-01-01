package httpapi_test

import (
	"net/http"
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
