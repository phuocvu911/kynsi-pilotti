package httpapi_test

import "testing"

const (
	supplier1ID = "5a0b1e00-0000-4000-8000-000000000001"
	supplier2ID = "5a0b1e00-0000-4000-8000-000000000002"
	supplier3ID = "5a0b1e00-0000-4000-8000-000000000003"
)

// The database also refuses what the API never sends.
func TestDatabaseRefusesOrderDetailsThatMakeNoSense(t *testing.T) {
	t.Parallel()
	api := newLoggedInAPI(t)
	api.saveItem(item1, `{"name":"Gel","kind":"usedUp","count":1,"warnAt":1}`)
	api.saveItem(item2, `{"name":"Scissors","kind":"lasts","count":1}`)
	insert := "INSERT INTO suppliers (id, name, lead_time_days, free_shipping_cents, shipping_fee_cents, terms_checked_on) VALUES "
	if _, err := api.pool.Exec(t.Context(), insert+"('"+supplier1ID+"', 'Tukku', 3, NULL, 0, '2027-01-01')"); err != nil {
		t.Fatalf("insert a supplier: %v", err)
	}
	for _, values := range []string{
		`'', 3, NULL, 0`,
		`repeat('a', 101), 3, NULL, 0`,
		`'TUKKU', 3, NULL, 0`,
		`'Other', -1, NULL, 0`,
		`'Other', 366, NULL, 0`,
		`'Other', 3, 0, 0`,
		`'Other', 3, 10000001, 0`,
		`'Other', 3, NULL, -1`,
		`'Other', 3, NULL, 10000001`,
		`'Other', 3, NULL, NULL`,
	} {
		if _, err := api.pool.Exec(t.Context(), insert+"('"+supplier2ID+"', "+values+", '2027-01-01')"); err == nil {
			t.Errorf("%s: want the database to refuse it", values)
		}
	}

	const supplier = "'" + supplier1ID + "'"
	update := func(id, set string) error {
		_, err := api.pool.Exec(t.Context(), "UPDATE inventory SET "+set+" WHERE id = '"+id+"'")
		return err
	}
	const all = "supplier_id = " + supplier + ", can_order_point = 1, target_level = 2, pack_size = 3, pack_price_cents = 4"
	for _, set := range []string{
		"supplier_id = " + supplier,
		"can_order_point = 1",
		"target_level = 1",
		"pack_size = 1",
		"pack_price_cents = 1",
		"supplier_id = " + supplier + ", can_order_point = 1, target_level = 2, pack_size = 3",
		"can_order_point = 1, target_level = 2, pack_size = 3, pack_price_cents = 4",
		"supplier_id = '" + supplier2ID + "', can_order_point = 1, target_level = 2, pack_size = 3, pack_price_cents = 4",
		"safety_stock = -1",
		"safety_stock = 100001",
		"gel_system = ''",
		"gel_system = repeat('a', 51)",
	} {
		if err := update(item1ID, set); err == nil {
			t.Errorf("%s: want the database to refuse it", set)
		}
	}
	if err := update(item2ID, all); err == nil {
		t.Error("want the database to refuse a supplier for what lasts")
	}
	if err := update(item1ID, all); err != nil {
		t.Errorf("all five: %v", err)
	}
}
