// Package sample fills an empty database with invented data, to try the app with.
package sample

import (
	"context"
	"errors"
	"fmt"
	"net"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/corrections"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/costs"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/db"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/inventory"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/invoices"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/months"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/sales"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/shares"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/splits"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/suppliers"
	"github.com/phuocvu911/kynsi-pilotti/api/internal/workers"
)

// ErrNotLocal means that the database may be a server's.
var ErrNotLocal = errors.New("the database is not on this computer")

// ErrNotEmpty means that the database may hold a real salon's data.
var ErrNotEmpty = errors.New("the database already has workers, business details, costs, inventory, suppliers or a closed month")

type employee struct {
	name string
	// dayOff is their free weekday, besides Sunday.
	dayOff      time.Weekday
	basisPoints int64
	// raisedTo is their percentage from the current month, or 0 when it stays.
	raisedTo int64
}

var employees = []employee{
	{name: "Liisa", dayOff: time.Monday, basisPoints: 4500},
	{name: "Minna", dayOff: time.Tuesday, basisPoints: 5000, raisedTo: 5500},
	{name: "Sofia", dayOff: time.Wednesday, basisPoints: 6000},
}

var salon = billing.Business{
	Address: billing.Address{
		Name: "Kynsistudio Malli", BusinessID: "1234567-1",
		Street: "Mallikatu 1 A", PostalCode: "00100", City: "Helsinki",
	},
	// A published example account.
	IBAN: "FI2112345600000785",
}

type chairRenter struct {
	name    string
	details billing.Renter
}

var renters = []chairRenter{
	{name: "Anh", details: billing.Renter{
		Address: billing.Address{
			Name: "Tmi Anh Nguyễn", BusinessID: "7654321-2",
			Street: "Esimerkkitie 5", PostalCode: "33100", City: "Tampere",
		},
		RentCents: 500_00, ChargesVAT: true,
	}},
	{name: "Bao", details: billing.Renter{
		Address:   billing.Address{Name: "Tmi Bao Tran", Street: "Esimerkkitie 7", PostalCode: "33100", City: "Tampere"},
		RentCents: 650_00,
	}},
}

// The first renter's invoice for the month before the current one has this rent by mistake.
const wrongRentCents = 520_00

// The one correction takes back part of a sale of this employee.
const (
	corrected      = "Minna"
	correctionID   = "5a3b1e00-0000-4000-8000-000000000001"
	correctedCents = -35_00
)

// monthlyCosts are what the salon pays each month, with VAT.
var monthlyCosts = []struct {
	// day is the day of the month.
	day            int
	name           string
	amountCents    int64
	vatBasisPoints int
}{
	// Renting out premises is usually without VAT.
	{day: 1, name: "Premises rent", amountCents: 1850_00},
	{day: 5, name: "Gel and supplies", amountCents: 486_40, vatBasisPoints: 2550},
	{day: 10, name: "Coffee for customers", amountCents: 38_60, vatBasisPoints: 1350},
	{day: 15, name: "Phone bill", amountCents: 29_90, vatBasisPoints: 2550},
	{day: 20, name: "Gel and supplies", amountCents: 312_75, vatBasisPoints: 2550},
}

// stock is the inventory. Two items that are used up are low.
var stock = []inventory.Item{
	{Name: "Acetone", Kind: inventory.UsedUp, Unit: inventory.Bottles, Count: 3, ReorderPoint: new(1)},
	{Name: "Fake nails", Kind: inventory.UsedUp, Unit: inventory.Pieces, Count: 2, ReorderPoint: new(5)},
	{Name: "Gel polish", Kind: inventory.UsedUp, Unit: inventory.Bottles, Count: 14, ReorderPoint: new(5)},
	{Name: "Paper towels", Kind: inventory.UsedUp, Unit: inventory.Pieces, Count: 4, ReorderPoint: new(4)},
	{Name: "Scissors", Kind: inventory.Lasts, Unit: inventory.Pieces, Count: 6},
	{Name: "UV lamps", Kind: inventory.Lasts, Unit: inventory.Pieces, Count: 3},
}

// shops are invented suppliers.
var shops = []suppliers.Supplier{
	{
		ID: "5a3b1e00-0000-4000-8000-000000000301", Name: "Example Nail Wholesale", LeadTimeDays: 3,
		FreeShippingCents: new(int64(150_00)), ShippingFeeCents: 9_90,
	},
	{
		ID: "5a3b1e00-0000-4000-8000-000000000302", Name: "Example Salon Supplies", LeadTimeDays: 7,
		ShippingFeeCents: 14_50,
	},
}

// orders are the order details of some items in stock, by name. Their supplier is an index in shops.
var orders = map[string]struct {
	shop    int
	details inventory.OrderDetails
}{
	"Acetone": {shop: 1, details: inventory.OrderDetails{
		SafetyStock: 1, CanOrderPoint: 3, TargetLevel: 6, PackSize: 1, PackPriceCents: 12_90, Flammable: true,
	}},
	"Fake nails": {details: inventory.OrderDetails{
		SafetyStock: 2, CanOrderPoint: 10, TargetLevel: 30, PackSize: 10, PackPriceCents: 8_50,
	}},
	"Gel polish": {details: inventory.OrderDetails{
		SafetyStock: 3, CanOrderPoint: 8, TargetLevel: 20, PackSize: 1, PackPriceCents: 16_90,
		GelSystem: new("LED gel"),
	}},
}

// Fill adds invented data that ends on the day before now: two months and the current one.
func Fill(ctx context.Context, pool *pgxpool.Pool, now time.Time) error {
	if err := checkLocal(pool); err != nil {
		return err
	}
	if err := db.Migrate(ctx, pool); err != nil {
		return fmt.Errorf("migrate database: %w", err)
	}
	if err := checkEmpty(ctx, pool); err != nil {
		return err
	}
	today := months.Today(now)
	current := today.AddDate(0, 0, 1-today.Day())
	first := current.AddDate(0, -2, 0)

	if err := billing.SaveBusiness(ctx, pool, salon); err != nil {
		return fmt.Errorf("save business details: %w", err)
	}
	renterIDs, err := addRenters(ctx, pool)
	if err != nil {
		return err
	}
	ids, err := addEmployees(ctx, pool, first, current)
	if err != nil {
		return err
	}
	if err := addSales(ctx, pool, ids, first, today); err != nil {
		return err
	}
	if err := addCosts(ctx, pool, first, today); err != nil {
		return err
	}
	// Before the inventory, which is ordered from them.
	if err := addSuppliers(ctx, pool, today); err != nil {
		return err
	}
	if err := addInventory(ctx, pool, now); err != nil {
		return err
	}
	if err := closeMonth(ctx, pool, first, now); err != nil {
		return err
	}
	if err := addCorrection(ctx, pool, ids, first); err != nil {
		return err
	}
	return addInvoices(ctx, pool, renterIDs, first, current.AddDate(0, -1, 0))
}

// checkLocal looks at every host that the pool may connect to, without connecting.
func checkLocal(pool *pgxpool.Pool) error {
	config := pool.Config().ConnConfig
	if !isLocal(config.Host) {
		return ErrNotLocal
	}
	for _, fallback := range config.Fallbacks {
		if !isLocal(fallback.Host) {
			return ErrNotLocal
		}
	}
	return nil
}

// isLocal reports whether host is this computer: its name, a loopback address or a Unix socket's folder.
func isLocal(host string) bool {
	ip := net.ParseIP(host)
	return strings.EqualFold(host, "localhost") || ip != nil && ip.IsLoopback() || filepath.IsAbs(host)
}

func checkEmpty(ctx context.Context, pool *pgxpool.Pool) error {
	list, err := workers.List(ctx, pool)
	if err != nil {
		return fmt.Errorf("list workers: %w", err)
	}
	business, err := billing.GetBusiness(ctx, pool)
	if err != nil {
		return fmt.Errorf("get business details: %w", err)
	}
	closed, err := months.ClosedThrough(ctx, pool)
	if err != nil {
		return fmt.Errorf("get the closed months: %w", err)
	}
	hasCosts, err := costs.Any(ctx, pool)
	if err != nil {
		return fmt.Errorf("look for costs: %w", err)
	}
	hasInventory, err := inventory.Any(ctx, pool)
	if err != nil {
		return fmt.Errorf("look for inventory: %w", err)
	}
	hasSuppliers, err := suppliers.Any(ctx, pool)
	if err != nil {
		return fmt.Errorf("look for suppliers: %w", err)
	}
	if len(list) > 0 || business != nil || closed != nil || hasCosts || hasInventory || hasSuppliers {
		return ErrNotEmpty
	}
	return nil
}

func addWorkers(ctx context.Context, pool *pgxpool.Pool, names []string, kind workers.Kind) ([]int64, error) {
	ids := []int64{}
	for _, name := range names {
		worker, err := workers.Add(ctx, pool, name, kind)
		if err != nil {
			return nil, fmt.Errorf("add worker %s: %w", name, err)
		}
		ids = append(ids, worker.ID)
	}
	return ids, nil
}

// addRenters returns their ids in the order of renters.
func addRenters(ctx context.Context, pool *pgxpool.Pool) ([]int64, error) {
	names := []string{}
	for _, r := range renters {
		names = append(names, r.name)
	}
	ids, err := addWorkers(ctx, pool, names, workers.ChairRenter)
	if err != nil {
		return nil, err
	}
	for i, r := range renters {
		if err := billing.SaveRenter(ctx, pool, ids[i], r.details); err != nil {
			return nil, fmt.Errorf("save the details of %s: %w", r.name, err)
		}
	}
	return ids, nil
}

// addEmployees returns their ids in the order of employees.
func addEmployees(ctx context.Context, pool *pgxpool.Pool, first, current time.Time) ([]int64, error) {
	names := []string{}
	for _, e := range employees {
		names = append(names, e.name)
	}
	ids, err := addWorkers(ctx, pool, names, workers.Employee)
	if err != nil {
		return nil, err
	}
	for i, e := range employees {
		if err := splits.Save(ctx, pool, ids[i], first, e.basisPoints); err != nil {
			return nil, fmt.Errorf("save the percentage of %s: %w", e.name, err)
		}
		if e.raisedTo == 0 {
			continue
		}
		if err := splits.Save(ctx, pool, ids[i], current, e.raisedTo); err != nil {
			return nil, fmt.Errorf("raise the percentage of %s: %w", e.name, err)
		}
	}
	return ids, nil
}

func isWorking(e employee, day time.Time) bool {
	return day.Weekday() != time.Sunday && day.Weekday() != e.dayOff
}

// amountCents is 80 to 400 euros in steps of 50 cents. It looks random, but the same day and
// employee always give the same amount.
func amountCents(day time.Time, i int) int64 {
	dayNumber := day.Unix() / (24 * 60 * 60)
	return 80_00 + (dayNumber*137+int64(i)*211)%641*50
}

func addSales(ctx context.Context, pool *pgxpool.Pool, ids []int64, first, today time.Time) error {
	for day := first; day.Before(today); day = day.AddDate(0, 0, 1) {
		for i, e := range employees {
			if !isWorking(e, day) {
				continue
			}
			total := sales.Total{WorkerID: ids[i], AmountCents: amountCents(day, i)}
			if err := sales.Save(ctx, pool, day, total); err != nil {
				return fmt.Errorf("save the sales of %s on %s: %w", e.name, day.Format(time.DateOnly), err)
			}
		}
	}
	return nil
}

// addCosts adds the costs of each month, up to yesterday.
func addCosts(ctx context.Context, pool *pgxpool.Pool, first, today time.Time) error {
	number := 0
	for month := first; month.Before(today); month = month.AddDate(0, 1, 0) {
		for _, c := range monthlyCosts {
			day := month.AddDate(0, 0, c.day-1)
			if !day.Before(today) {
				break
			}
			number++
			cost := costs.Cost{
				ID:   fmt.Sprintf("5a3b1e00-0000-4000-8000-%012d", 100+number),
				Name: c.name, AmountCents: c.amountCents, VATBasisPoints: c.vatBasisPoints,
			}
			if err := costs.Save(ctx, pool, cost, day); err != nil {
				return fmt.Errorf("save %s of %s: %w", c.name, day.Format(time.DateOnly), err)
			}
		}
	}
	return nil
}

// addSuppliers adds the shops, their terms checked yesterday.
func addSuppliers(ctx context.Context, pool *pgxpool.Pool, today time.Time) error {
	yesterday := today.AddDate(0, 0, -1)
	for _, shop := range shops {
		if err := suppliers.Save(ctx, pool, shop, yesterday, today); err != nil {
			return fmt.Errorf("save %s: %w", shop.Name, err)
		}
	}
	return nil
}

func addInventory(ctx context.Context, pool *pgxpool.Pool, now time.Time) error {
	for i, item := range stock {
		item.ID = fmt.Sprintf("5a3b1e00-0000-4000-8000-%012d", 200+i)
		if _, err := inventory.Save(ctx, pool, item, now); err != nil {
			return fmt.Errorf("save %s: %w", item.Name, err)
		}
		order, ok := orders[item.Name]
		if !ok {
			continue
		}
		order.details.SupplierID = shops[order.shop].ID
		if err := inventory.SetOrderDetails(ctx, pool, item.ID, order.details); err != nil {
			return fmt.Errorf("save the order details of %s: %w", item.Name, err)
		}
	}
	return nil
}

// closeMonth closes the month that starts on first, with the shares it has.
func closeMonth(ctx context.Context, pool *pgxpool.Pool, first, now time.Time) error {
	list, err := shares.ForMonth(ctx, pool, first)
	if err != nil {
		return fmt.Errorf("calculate shares: %w", err)
	}
	seen := []months.SeenShare{}
	for _, share := range list {
		if share.ShareCents == nil {
			return fmt.Errorf("close month: %w", months.ErrMissing)
		}
		seen = append(seen, months.SeenShare{WorkerID: share.WorkerID, ShareCents: *share.ShareCents})
	}
	if err := months.Close(ctx, pool, first, now, seen); err != nil {
		return fmt.Errorf("close month: %w", err)
	}
	return nil
}

// addCorrection takes back part of a sale in the closed month that starts on first.
func addCorrection(ctx context.Context, pool *pgxpool.Pool, ids []int64, first time.Time) error {
	for i, e := range employees {
		if e.name != corrected {
			continue
		}
		day := first.AddDate(0, 0, 9)
		for !isWorking(e, day) {
			day = day.AddDate(0, 0, 1)
		}
		correction := corrections.Correction{ID: correctionID, WorkerID: ids[i], AmountCents: correctedCents}
		if err := corrections.Save(ctx, pool, correction, day); err != nil {
			return fmt.Errorf("save the correction: %w", err)
		}
	}
	return nil
}

// addInvoices bills every renter for the two months before the current one, on their first day. The first
// renter's later invoice is wrong, so it is credited and made again the next day. The order keeps
// the invoice numbers rising with their dates.
func addInvoices(ctx context.Context, pool *pgxpool.Pool, ids []int64, first, second time.Time) error {
	for _, id := range ids {
		if _, err := bill(ctx, pool, id, first, first); err != nil {
			return err
		}
	}

	wrong := renters[0].details
	wrong.RentCents = wrongRentCents
	if err := billing.SaveRenter(ctx, pool, ids[0], wrong); err != nil {
		return fmt.Errorf("save the wrong rent: %w", err)
	}
	var toCredit int64
	for i, id := range ids {
		invoice, err := bill(ctx, pool, id, second, second)
		if err != nil {
			return err
		}
		if i == 0 {
			toCredit = invoice.Number
		}
	}

	nextDay := second.AddDate(0, 0, 1)
	if _, _, err := invoices.Credit(ctx, pool, toCredit, nextDay); err != nil {
		return fmt.Errorf("credit invoice %d: %w", toCredit, err)
	}
	if err := billing.SaveRenter(ctx, pool, ids[0], renters[0].details); err != nil {
		return fmt.Errorf("save the right rent: %w", err)
	}
	_, err := bill(ctx, pool, ids[0], second, nextDay)
	return err
}

func bill(ctx context.Context, pool *pgxpool.Pool, workerID int64, month, today time.Time) (invoices.Invoice, error) {
	invoice, _, err := invoices.Create(ctx, pool, workerID, month, today)
	if err != nil {
		return invoices.Invoice{}, fmt.Errorf("bill %s: %w", month.Format("2006-01"), err)
	}
	return invoice, nil
}
