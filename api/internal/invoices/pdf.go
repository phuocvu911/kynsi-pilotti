package invoices

import (
	"bytes"
	_ "embed" // For the fonts.
	"fmt"
	"strconv"
	"strings"
	"time"

	"codeberg.org/go-pdf/fpdf"

	"github.com/phuocvu911/kynsi-pilotti/api/internal/billing"
)

// PDF's built-in fonts can't write names such as Nguyễn.
var (
	//go:embed fonts/DejaVuSansCondensed.ttf
	regularFont []byte
	//go:embed fonts/DejaVuSansCondensed-Bold.ttf
	boldFont []byte
)

// Millimetres on an A4 page.
const (
	left       = 20.0
	middle     = 115.0
	fullWidth  = 170.0
	halfWidth  = 75.0
	lineHeight = 5.5
)

// PDF writes the invoice in Finnish. The tax office's list of what it has to say:
// https://www.vero.fi/en/detailed-guidance/guidance/48090/vat-invoice-requirements/
func (i Invoice) PDF() ([]byte, error) {
	p := page{fpdf.New("P", "mm", "A4", "")}
	p.AddUTF8FontFromBytes("invoice", "", regularFont)
	p.AddUTF8FontFromBytes("invoice", "B", boldFont)
	p.SetMargins(left, left, left)
	// The longest details still fit on one page.
	p.SetAutoPageBreak(false, 0)
	p.SetLang("fi-FI")
	p.SetCreationDate(i.IssuedOn)
	p.SetModificationDate(i.IssuedOn)
	title := "LASKU"
	if i.Credits != nil {
		title = "HYVITYSLASKU"
	}
	p.SetTitle(fmt.Sprintf("%s %d", title, i.Number), true)
	p.AddPage()

	p.write(left, 20, halfWidth, "B", 20, title)
	facts := [][2]string{
		{"Laskun numero", strconv.FormatInt(i.Number, 10)},
		{"Laskun päivä", date(i.IssuedOn)},
	}
	if i.DueOn != nil {
		facts = append(facts,
			[2]string{"Eräpäivä", date(*i.DueOn)},
			[2]string{"Maksuehto", fmt.Sprintf("%d pv netto", daysToPay)},
			[2]string{"Viitenumero", i.reference()})
	}
	p.pairs(middle, 22, facts)

	p.write(left, 58, halfWidth, "B", 9, "Myyjä")
	sellerEnd := p.party(left, i.Seller.Address,
		"Y-tunnus "+i.Seller.BusinessID, "ALV-tunnus FI"+strings.ReplaceAll(i.Seller.BusinessID, "-", ""))
	p.write(middle, 58, halfWidth, "B", 9, "Ostaja")
	var buyerID []string
	if i.Buyer.BusinessID != "" {
		buyerID = []string{"Y-tunnus " + i.Buyer.BusinessID}
	}
	buyerEnd := p.party(middle, i.Buyer, buyerID...)

	y := max(115, sellerEnd+15, buyerEnd+15)
	if i.Credits != nil {
		p.write(left, y-10, fullWidth, "", 10, fmt.Sprintf("Hyvitys laskulle %d", *i.Credits))
	}
	p.row(y, "B", "Kuvaus", "Määrä", "Yksikköhinta, veroton", "ALV", "Veroton")
	p.Line(left, y+7, left+fullWidth, y+7)
	vat := "Veroton"
	if i.VATBasisPoints != nil {
		vat = percentage(*i.VATBasisPoints)
	}
	p.row(y+9, "", "Tuolipaikan vuokra", "1 kk", euros(i.RentCents), vat, euros(i.RentCents))
	p.write(left, y+9+lineHeight, halfWidth, "", 9, date(i.Month)+"–"+date(lastDay(i.Month)))
	p.Line(left, y+24, left+fullWidth, y+24)

	totals := [][2]string{{"Veroton yhteensä", euros(i.RentCents) + " €"}}
	if i.VATBasisPoints == nil {
		totals = append(totals, [2]string{"ALV", "Veroton myynti"})
	} else {
		totals = append(totals, [2]string{"ALV " + vat, euros(i.VATCents) + " €"})
	}
	p.SetFont("invoice", "", 10)
	for n, total := range totals {
		p.place(middle, y+29+float64(n)*lineHeight, 35, "L", total[0])
		p.place(middle+35, y+29+float64(n)*lineHeight, 40, "R", total[1])
	}
	p.SetFont("invoice", "B", 12)
	p.place(middle, y+43, 35, "L", "Yhteensä")
	p.place(middle+35, y+43, 40, "R", euros(i.TotalCents())+" €")

	if i.DueOn != nil {
		p.Line(left, 230, left+fullWidth, 230)
		p.write(left, 234, halfWidth, "B", 9, "Maksutiedot")
		p.pairs(left, 241, [][2]string{
			{"Saaja", i.Seller.Name},
			{"Tilinumero", groups(i.Seller.IBAN)},
			{"Viitenumero", i.reference()},
			{"Eräpäivä", date(*i.DueOn)},
			{"Maksettava", euros(i.TotalCents()) + " €"},
		})
	}
	var out bytes.Buffer
	err := p.Output(&out)
	return out.Bytes(), err
}

type page struct{ *fpdf.Fpdf }

// place writes one line in the current font.
func (p page) place(x, y, width float64, align, text string) {
	p.SetXY(x, y)
	p.CellFormat(width, lineHeight, text, "", 0, align, false, 0, "")
}

// write writes text over as many lines as it needs, and returns where the next line starts.
func (p page) write(x, y, width float64, style string, size float64, text string) float64 {
	p.SetFont("invoice", style, size)
	p.SetXY(x, y)
	p.MultiCell(width, lineHeight, text, "", "L", false)
	return p.GetY()
}

// pairs writes a list of names and values.
func (p page) pairs(x, y float64, list [][2]string) {
	for _, pair := range list {
		next := p.write(x, y, 35, "", 10, pair[0])
		y = max(next, p.write(x+35, y, left+fullWidth-x-35, "", 10, pair[1]))
	}
}

// party writes a name and address, and returns where the next line starts.
func (p page) party(x float64, a billing.Address, ids ...string) float64 {
	y := 64.0
	for _, line := range append([]string{a.Name, a.Street, a.PostalCode + " " + a.City}, ids...) {
		y = p.write(x, y, halfWidth, "", 10, line)
	}
	return y
}

// row writes the columns of the table.
func (p page) row(y float64, style string, columns ...string) {
	p.SetFont("invoice", style, 10)
	x := left
	for i, width := range []float64{60, 20, 45, 20, 25} {
		align := "R"
		if i == 0 {
			align = "L"
		}
		p.place(x, y, width, align, columns[i])
		x += width
	}
}

// reference is the number a bank matches the payment by. Its last digit is a check digit: the other
// digits from the right, times 7, 3 and 1 in turn, are added up, and it takes the sum to the next ten.
func (i Invoice) reference() string {
	sum := int64(0)
	for n, weights := i.Number, []int64{7, 3, 1}; n > 0; n /= 10 {
		sum += n % 10 * weights[0]
		weights = append(weights[1:], weights[0])
	}
	return strconv.FormatInt(i.Number*10+(10-sum%10)%10, 10)
}

func date(day time.Time) string { return day.Format("2.1.2006") }

// euros writes cents as 1 234,50.
func euros(cents int64) string {
	sign := ""
	if cents < 0 {
		sign, cents = "−", -cents
	}
	whole := strconv.FormatInt(cents/100, 10)
	for at := len(whole) - 3; at > 0; at -= 3 {
		whole = whole[:at] + "\u00a0" + whole[at:]
	}
	return fmt.Sprintf("%s%s,%02d", sign, whole, cents%100)
}

// percentage writes basis points as 25,5 %.
func percentage(basisPoints int64) string {
	number := strconv.FormatFloat(float64(basisPoints)/100, 'f', -1, 64)
	return strings.Replace(number, ".", ",", 1) + "\u00a0%"
}

// groups puts a space after every four characters.
func groups(iban string) string {
	var out strings.Builder
	for i, r := range iban {
		if i > 0 && i%4 == 0 {
			out.WriteByte(' ')
		}
		out.WriteRune(r)
	}
	return out.String()
}
