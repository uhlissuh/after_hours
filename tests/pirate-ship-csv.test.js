import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("Pirate Ship CSV has the required columns and safely quotes values", () => {
  const context = {};
  context.window = context;
  runInNewContext(readFileSync(new URL("../admin/pirate-ship-csv.js", import.meta.url), "utf8"), context);
  const csv = context.pirateShipCsv([
    { customer_name: "Ada \"Ace\" Lovelace", address_line1: "123 Main St", address_line2: "Apt 4", address_city: "Portland", address_state: "OR", address_postal_code: "02134", address_country: "US" },
    { customer_name: "=HYPERLINK()", address_line1: "9 Elm", address_line2: null, address_city: "Boston", address_state: "MA", address_postal_code: "02110", address_country: "US" }
  ]);
  assert.equal(csv,
    '"Name","Address","City","State","Zipcode","Country"\r\n' +
    '"Ada ""Ace"" Lovelace","123 Main St, Apt 4","Portland","OR","02134","US"\r\n' +
    '"\'=HYPERLINK()","9 Elm","Boston","MA","02110","US"\r\n');
});
