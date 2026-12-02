// Builds a shipping-address CSV for Pirate Ship's spreadsheet import.
(function (root) {
  const HEADERS = ["Name", "Address", "City", "State", "Zipcode", "Country"];

  function cell(value) {
    let text = String(value ?? "").replace(/\s+/g, " ").trim();
    // Keep spreadsheet apps from treating a value as a formula.
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function row(order) {
    return [
      order.customer_name,
      [order.address_line1, order.address_line2].filter(Boolean).join(", "),
      order.address_city,
      order.address_state,
      order.address_postal_code,
      order.address_country
    ];
  }

  function pirateShipCsv(orders) {
    return [HEADERS, ...orders.map(row)].map(fields => fields.map(cell).join(",")).join("\r\n") + "\r\n";
  }

  root.pirateShipCsv = pirateShipCsv;
})(typeof window !== "undefined" ? window : globalThis);
