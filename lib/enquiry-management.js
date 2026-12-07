const { createHash } = require("node:crypto");

const SOURCES = new Set(["website", "email", "whatsapp", "phone", "other"]);
const STATUSES = new Set(["new", "reviewing", "ready", "closed"]);
const CURRENCIES = new Set(["USD", "KES", "EUR", "GBP"]);

function cleanText(value, maxLength) {
    return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validDate(value) {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseOptionalInteger(value, label, errors) {
    if (value === undefined || value === null || value === "") return null;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > 100) {
        errors.push(`${label} must be a whole number from 0 to 100.`);
        return null;
    }
    return number;
}

function parseEnquiry(input = {}) {
    const errors = [];
    const name = cleanText(input.name, 120);
    const email = cleanText(input.email, 254).toLowerCase();
    const phone = cleanText(input.phone, 60);
    const country = cleanText(input.country, 100);
    const destination = cleanText(input.destination, 180);
    const travelStartDate = cleanText(input.travelStartDate, 10);
    const travelEndDate = cleanText(input.travelEndDate, 10);
    const budgetCurrency = cleanText(input.budgetCurrency, 3).toUpperCase();
    const accommodationPreference = cleanText(input.accommodationPreference, 500);
    const specialRequests = cleanText(input.specialRequests, 4000);
    const originalMessage = cleanText(input.originalMessage, 12000);
    const source = SOURCES.has(input.source) ? input.source : "other";
    const status = STATUSES.has(input.status) ? input.status : "new";
    const adults = parseOptionalInteger(input.adults, "Adults", errors);
    const children = parseOptionalInteger(input.children, "Children", errors);
    let budgetAmount = null;

    if (!email && !phone) errors.push("Add an email address or telephone number so staff can follow up.");
    if (input.source && !SOURCES.has(input.source)) errors.push("Choose a valid enquiry source.");
    if (input.status && !STATUSES.has(input.status)) errors.push("Choose a valid enquiry status.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("Enter a valid email address.");
    if (!validDate(travelStartDate)) errors.push("Enter a valid travel start date.");
    if (!validDate(travelEndDate)) errors.push("Enter a valid travel end date.");
    if (travelStartDate && travelEndDate && travelEndDate < travelStartDate) {
        errors.push("The travel end date must be on or after the start date.");
    }
    if (budgetCurrency && !CURRENCIES.has(budgetCurrency)) errors.push("Choose USD, KES, EUR, or GBP for the budget currency.");
    if (input.budgetAmount !== undefined && input.budgetAmount !== null && input.budgetAmount !== "") {
        if (!/^\d+(?:\.\d{1,2})?$/.test(String(input.budgetAmount).trim())) {
            errors.push("Enter a valid budget amount with no more than two decimal places.");
        } else {
            budgetAmount = Number(input.budgetAmount);
            if (!Number.isFinite(budgetAmount) || budgetAmount < 0 || budgetAmount > 100000000) {
                errors.push("Budget amount must be between 0 and 100,000,000.");
            }
        }
    }
    if (budgetAmount !== null && !budgetCurrency) errors.push("Choose a currency for the budget amount.");
    if (adults !== null && children !== null && adults + children > 100) errors.push("The total number of travellers cannot exceed 100.");

    const rawInterests = Array.isArray(input.safariInterests)
        ? input.safariInterests
        : cleanText(input.safariInterests, 1200).split(",");
    const safariInterests = [...new Set(rawInterests
        .filter((value) => typeof value === "string")
        .map((value) => cleanText(value, 80))
        .filter(Boolean))].slice(0, 20);
    const sourceExternalId = cleanText(input.sourceExternalId, 200);

    const data = {
        name,
        email,
        phone,
        country,
        destination,
        travel_start_date: travelStartDate || null,
        travel_end_date: travelEndDate || null,
        dates_flexible: input.datesFlexible === true || input.datesFlexible === "true",
        adults,
        children,
        budget_amount: budgetAmount,
        budget_currency: budgetCurrency || null,
        accommodation_preference: accommodationPreference,
        special_requests: specialRequests,
        safari_interests: safariInterests,
        original_message: originalMessage,
        source,
        source_external_id: sourceExternalId || null,
        status
    };

    const normalized = (value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
    const contact = email || phone.replace(/[^\d+]/g, "");
    const duplicateIdentity = sourceExternalId
        ? `source:${source}:${normalized(sourceExternalId)}`
        : [contact, normalized(destination), travelStartDate, travelEndDate, normalized(originalMessage || specialRequests)]
            .join("|");
    const dedupeKey = createHash("sha256").update(duplicateIdentity).digest("hex");

    return { data, dedupeKey, errors };
}

module.exports = { CURRENCIES, SOURCES, STATUSES, parseEnquiry };
