// Package cents rounds exact amounts of money.
package cents

import "math/big"

// Round rounds an exact number of cents to a whole one, and half a cent up.
func Round(amount *big.Rat) int64 {
	twice := new(big.Int).Mul(amount.Num(), big.NewInt(2))
	twice.Add(twice, amount.Denom())
	// The denominator is positive, so Div rounds down for negative amounts too.
	return twice.Div(twice, new(big.Int).Mul(amount.Denom(), big.NewInt(2))).Int64()
}
