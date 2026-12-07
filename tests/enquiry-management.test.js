const test = require("node:test");
const assert = require("node:assert/strict");
const { parseEnquiry } = require("../lib/enquiry-management");

test("parses customer and travel details into database fields", () => {
    const result = parseEnquiry({
        name: "  Alex Traveller ",
        email: "ALEX@example.com",
        phone: "+254 700 000 000",
        destination: "Amboseli",
        travelStartDate: "2027-07-10",
        travelEndDate: "2027-07-13",
        adults: "2",
        children: "1",
        budgetAmount: "2500.50",
        budgetCurrency: "USD",
        safariInterests: "wildlife, photography, wildlife",
        source: "whatsapp",
        status: "reviewing"
    });

    assert.deepEqual(result.errors, []);
    assert.equal(result.data.name, "Alex Traveller");
    assert.equal(result.data.email, "alex@example.com");
    assert.equal(result.data.adults, 2);
    assert.equal(result.data.children, 1);
    assert.equal(result.data.budget_amount, 2500.5);
    assert.deepEqual(result.data.safari_interests, ["wildlife", "photography"]);
    assert.equal(result.data.status, "reviewing");
    assert.match(result.dedupeKey, /^[a-f0-9]{64}$/);
});

test("normalizes equivalent enquiries to the same duplicate key", () => {
    const first = parseEnquiry({
        email: "ALEX@example.com", destination: "Masai Mara", travelStartDate: "2027-07-10",
        travelEndDate: "2027-07-15", originalMessage: "  Looking   for a safari  "
    });
    const second = parseEnquiry({
        email: "alex@example.com", destination: "masai mara", travelStartDate: "2027-07-10",
        travelEndDate: "2027-07-15", originalMessage: "Looking for a safari"
    });
    assert.equal(first.dedupeKey, second.dedupeKey);
});

test("provider message IDs make import retries idempotent", () => {
    const first = parseEnquiry({ source: "email", sourceExternalId: "msg-123", email: "alex@example.com" });
    const retry = parseEnquiry({ source: "email", sourceExternalId: "MSG-123", email: "alex@example.com" });
    assert.equal(first.dedupeKey, retry.dedupeKey);
});

test("rejects invalid dates, unsupported currency, and missing contact details", () => {
    const result = parseEnquiry({
        travelStartDate: "2027-02-30",
        travelEndDate: "2027-02-01",
        budgetAmount: "50",
        budgetCurrency: "CAD"
    });
    assert.ok(result.errors.some((error) => error.includes("email address or telephone")));
    assert.ok(result.errors.some((error) => error.includes("valid travel start date")));
    assert.ok(result.errors.some((error) => error.includes("end date")));
    assert.ok(result.errors.some((error) => error.includes("currency")));
});

test("requires email or telephone contact and limits traveller counts", () => {
    const missingContact = parseEnquiry({ name: "Alex" });
    const tooMany = parseEnquiry({ name: "Alex", adults: "60", children: "50" });
    assert.ok(missingContact.errors.some((error) => error.includes("email address or telephone")));
    assert.ok(tooMany.errors.some((error) => error.includes("total number of travellers")));
});
