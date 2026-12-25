"""A second version of the retirement model, used to check the first.

It is written separately from src/engine, works in different steps where it can
(for example, a closed formula for the mortgage), and shares no code or tables.

    node make-reference-cases.js cases.json
    python3 reference_model.py cases.json
"""

import json
import sys

INFINITY = float("inf")
LARGEST_DIFFERENCE = 0.003  # Share of the amount being compared.

BRACKET_TOPS = {
    "s": [12800, 52025, 109125, 208325, 264550, 661375, INFINITY],
    "m": [25600, 104050, 218250, 416650, 529100, 793650, INFINITY],
}
BRACKET_RATES = [0.10, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37]

# IRS Uniform Lifetime Table, ages 73 to 110.
LIFE_EXPECTANCY = dict(
    zip(
        range(73, 111),
        [26.5, 25.5, 24.6, 23.7, 22.9, 22.0, 21.1, 20.2, 19.4, 18.5, 17.7, 16.8, 16.0]
        + [15.2, 14.4, 13.7, 12.9, 12.2, 11.5, 10.8, 10.1, 9.5, 8.9, 8.4, 7.8, 7.3]
        + [6.8, 6.4, 6.0, 5.6, 5.2, 4.9, 4.6, 4.3, 4.1, 3.9, 3.7, 3.5],
    )
)

# Federal default age curve for marketplace premiums, ages 21 to 64.
PREMIUMS = dict(
    zip(
        range(21, 65),
        [1, 1, 1, 1, 1.004, 1.024, 1.048, 1.087, 1.119, 1.135, 1.159, 1.183, 1.198]
        + [1.214, 1.222, 1.230, 1.238, 1.246, 1.262, 1.278, 1.302, 1.325, 1.357, 1.397]
        + [1.444, 1.500, 1.563, 1.635, 1.706, 1.786, 1.865, 1.952, 2.040, 2.135, 2.230]
        + [2.333, 2.437, 2.548, 2.603, 2.714, 2.810, 2.873, 2.952, 3.0],
    )
)

CLAIMING = {
    "62": 0.70,
    "63": 0.75,
    "64": 0.80,
    "65": 13 / 15,
    "66": 14 / 15,
    "67": 1,
    "68": 1.08,
    "69": 1.16,
    "70": 1.24,
}


def bisect(passes, low, high, steps):
    """Smallest value between low and high that passes."""
    for _ in range(steps):
        middle = (low + high) / 2
        if passes(middle):
            high = middle
        else:
            low = middle
    return high


def taxable_benefits(married, other, benefits, prices):
    """IRS Publication 915 worksheet, worked in the dollars of the year."""
    other, benefits = other * prices, benefits * prices
    base, band = (32000, 12000) if married else (25000, 9000)
    over = other + benefits / 2 - base
    if over <= 0:
        return 0
    first_part = min(min(over, band) / 2, benefits / 2)
    return min(0.85 * max(0, over - band) + first_part, 0.85 * benefits) / prices


def income_tax(home, ordinary, benefits, age, prices):
    married = home["status"] == "m"
    deduction = 33200 if married else 16600
    if age >= 65:
        deduction += 3400 if married else 2100
    taxable = ordinary + taxable_benefits(married, ordinary, benefits, prices) - deduction
    taxable = max(0, taxable)
    tops = BRACKET_TOPS[home["status"]]
    floors = [0] + tops[:-1]
    federal = sum(
        max(0, min(taxable, top) - floor) * rate
        for floor, top, rate in zip(floors, tops, BRACKET_RATES)
    )
    return federal + ordinary * home["state"] / 100


def mortgage_balance(home, months):
    owed, rate, payment = home["mbal"], home["rate"] / 1200, home["mpay"]
    if owed <= 0:
        return 0
    if rate == 0:
        return max(0, owed - payment * months)
    growth = (1 + rate) ** months
    return max(0, owed * growth - payment * (growth - 1) / rate)


def mortgage_paid(home, year):
    rate = home["rate"] / 1200
    return sum(
        min(home["mpay"], mortgage_balance(home, month) * (1 + rate))
        for month in range(12 * year, 12 * year + 12)
    )


def full_benefit(earnings):
    return (
        0.9 * min(earnings, 1340)
        + 0.32 * max(0, min(earnings, 8077) - 1340)
        + 0.15 * max(0, earnings - 8077)
    )


def benefit_share_kept(home, retire):
    """Share of the ssa.gov estimate left after stopping work early."""
    if home["claim"] == "now" or home["ss"] == 0 or home["age"] >= 67:
        return 1
    worked = home["yrs"] + max(0, retire - home["age"])
    if worked < 10:
        return 0
    each = home["ss"] / (2 if home["status"] == "m" else 1)
    earnings = bisect(lambda guess: full_benefit(guess) >= each, 0, 1e6, 80)
    share = min(35, worked) / min(35, home["yrs"] + 67 - home["age"])
    return full_benefit(earnings * min(1, share)) / each


def cash_from_sale(home, plan, years, inflation, home_growth):
    """Cash left from the sale in today's dollars, after any smaller home."""
    married = home["status"] == "m"
    price = home["home"] * (1 + home["hgrow"] / 100) ** years
    costs = price * home["scost"] / 100
    gain = max(0, price - costs - home["basis"] - (500000 if married else 250000))
    prices = inflation**years
    top_of_15 = (633600 if married else 563200) * prices
    tax = (
        0.15 * min(gain, top_of_15)
        + 0.20 * max(0, gain - top_of_15)
        + 0.038 * max(0, gain - (250000 if married else 200000))
        + gain * home["state"] / 100
    )
    cash = (price - costs - mortgage_balance(home, 12 * years) - tax) / prices
    return cash - (home["nprice"] * home_growth**years if plan == "down" else 0)


class Model:
    """One household with one plan for the house."""

    def __init__(self, home, plan, this_year):
        self.home, self.plan = home, plan
        self.inflation = 1 + home["infl"] / 100
        self.growth_before = (1 + home["pre"] / 100) / self.inflation
        self.growth_after = (1 + home["post"] / 100) / self.inflation
        self.retire = max(home["age"], home["retire"])
        self.people = 2 if home["status"] == "m" else 1
        self.required_from = 73 if this_year - home["age"] < 1960 else 75
        self.benefit_kept = benefit_share_kept(home, self.retire)

        self.sell_age, self.sale_cash = None, 0
        if plan != "keep":
            chosen = self.retire if home["sellAuto"] else home["sell"]
            self.sell_age = max(chosen, home["age"])
            home_growth = (1 + home["hgrow"] / 100) / self.inflation
            years = self.sell_age - home["age"]
            self.sale_cash = cash_from_sale(home, plan, years, self.inflation, home_growth)
        self.save_until_retirement()

    def save_until_retirement(self):
        home, growth = self.home, self.growth_before
        years = self.retire - home["age"]
        self.ira = min(home["ira"], home["k401"]) * growth**years
        self.roth_paid_in = min(home["rbasis"], home["roth"]) / self.inflation**years
        self.roth_paid_in += sum(12 * home["rothc"] / self.inflation**j for j in range(years))
        pre_tax, roth, other, sale = home["k401"], home["roth"], home["other"], 0
        for age in range(home["age"], self.retire):
            if age == self.sell_age:
                sale += self.sale_cash
            pre_tax = pre_tax * growth + 12 * home["k401c"]
            roth = roth * growth + 12 * home["rothc"]
            other = other * (growth - 0.004) + 12 * home["otherc"]
            sale *= growth - 0.004
        self.pre_tax, self.roth, self.other, self.sale = pre_tax, roth, other, sale
        self.have = pre_tax + roth + other

    def fixed_income(self, age):
        """Social Security, pension and part-time pay in a year."""
        home, benefits = self.home, 0
        if home["claim"] == "now":
            benefits = 12 * home["ss"]
        elif age >= int(home["claim"]):
            benefits = 12 * home["ss"] * CLAIMING[home["claim"]] * self.benefit_kept
        pension = 12 * home["pension"] if age >= home["penage"] else 0
        pay = 12 * home["part"] if age < home["partend"] else 0
        return benefits, pension, pay

    def bills(self, age):
        home, year = self.home, age - self.home["age"]
        if self.sell_age is None or age < self.sell_age:
            housing = 12 * home["hcost"] + mortgage_paid(home, year) / self.inflation**year
        else:
            housing = 12 * (home["ncost"] if self.plan == "down" else home["rent"])
        monthly = home["h1"] * PREMIUMS[max(21, age)] / PREMIUMS[60] if age < 65 else home["h2"]
        health = 12 * self.people * monthly * (1 + home["hx"] / 100) ** year
        return 12 * home["spend"] + housing + health

    def runs_out_at(self, scale):
        """Age the money runs out with savings multiplied by scale, or None."""
        pre_tax, roth, cash = self.pre_tax * scale, self.roth * scale, self.other * scale
        cash += self.sale
        ira = min(pre_tax, self.ira * scale)
        paid_in = min(roth, self.roth_paid_in * scale)

        for age in range(self.retire, self.home["end"] + 1):
            need = self.bills(age)
            if age == self.sell_age:
                cash += self.sale_cash
            if cash < 0:
                need, cash = need - cash, 0
            required = pre_tax / LIFE_EXPECTANCY[min(age, 110)] if age >= self.required_from else 0
            exempt = max(0, pre_tax - ira) if self.retire >= 55 else 0
            year = Year(self, age, exempt)

            missing = need - year.income(required, 0)
            withdrawn, tax_free, growth = required, 0, 0
            if missing <= 0:
                cash -= missing
            else:
                from_cash = min(cash, missing)
                cash -= from_cash
                if missing - from_cash > 0.01:
                    target = need - from_cash
                    withdrawn, tax_free, growth = year.withdraw(
                        target, required, pre_tax, roth, paid_in
                    )
                    if target - year.income(withdrawn, growth) - tax_free > 1:
                        return age

            pre_tax = (pre_tax - withdrawn) * self.growth_after
            ira = min(ira * self.growth_after, pre_tax)
            roth = (roth - tax_free - growth) * self.growth_after
            paid_in = max(0, paid_in - tax_free) / self.inflation
            cash *= self.growth_after - 0.004
        return None

    def share_needed(self):
        """Smallest share of the savings that lasts."""
        if self.runs_out_at(0) is None:
            return 0
        enough = 1
        while self.runs_out_at(enough) is not None and enough < 1e5:
            enough *= 2
        return bisect(lambda share: self.runs_out_at(share) is None, 0, enough, 32)


class Year:
    """Income, tax and penalties for one year of retirement."""

    def __init__(self, model, age, exempt):
        self.home, self.age, self.exempt = model.home, age, exempt
        self.benefits, self.pension, self.pay = model.fixed_income(age)
        self.prices = model.inflation ** (age - model.home["age"])
        self.penalty = 0.1 if age < 59 else 0.05 if age == 59 else 0

    def income(self, withdrawn, roth_growth):
        ordinary = withdrawn + roth_growth + self.pension + self.pay
        tax = income_tax(self.home, ordinary, self.benefits, self.age, self.prices)
        penalty = self.penalty * (max(0, withdrawn - self.exempt) + roth_growth)
        return ordinary + self.benefits - 0.0765 * self.pay - tax - penalty

    def withdraw(self, target, required, pre_tax, roth, paid_in):
        """Amounts from pre-tax, tax-free Roth and taxed Roth growth."""
        withdrawn, tax_free, growth = required, 0, 0
        order = ["pre-tax", "roth"]
        if self.penalty:
            order = ["exempt", "paid in", "pre-tax", "growth"]
        for source in order:
            missing = target - self.income(withdrawn, growth) - tax_free
            if missing <= 0.01:
                break
            if source == "paid in":
                tax_free = min(missing, paid_in, roth)
            elif source == "roth":
                tax_free = min(missing, roth)
            elif source == "growth":
                wanted = target - tax_free
                growth = self.reach(lambda x: self.income(withdrawn, x), 0, roth - tax_free, wanted)
            else:
                limit = self.exempt if source == "exempt" else pre_tax
                wanted = target - tax_free
                if limit > withdrawn:
                    withdrawn = self.reach(lambda x: self.income(x, 0), withdrawn, limit, wanted)
        return withdrawn, tax_free, growth

    @staticmethod
    def reach(income, low, high, wanted):
        if income(high) <= wanted:
            return high
        return bisect(lambda amount: income(amount) >= wanted, low, high, 45)


def check(case):
    """Largest relative difference for a case, and whether it matches."""
    model = Model(case["v"], case["p"], case["year"])
    need = model.share_needed() * model.have
    difference = abs(model.have - case["have"]) / max(model.have, 1)
    # With almost no savings, the amount needed is not a meaningful multiple of them.
    if case["need"] < 1e8:
        difference = max(difference, abs(need - case["need"]) / max(need, 2000))
    same_age = model.runs_out_at(1) == case["short"]
    return difference, same_age and difference <= LARGEST_DIFFERENCE


def main():
    with open(sys.argv[1], encoding="utf-8") as file:
        cases = json.load(file)
    results = [check(case) for case in cases]
    failed = [case for case, (_, matches) in zip(cases, results) if not matches]
    for case in failed[:5]:
        print("Different:", json.dumps(case))
    largest = max(difference for difference, _ in results)
    print(f"{len(cases)} cases, {len(failed)} different, largest difference {largest:.4%}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
