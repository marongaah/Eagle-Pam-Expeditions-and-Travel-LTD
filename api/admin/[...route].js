const { jsonResponse } = require("../../lib/booking-portal");

const handlers = {
    "booking-requests": require("../../lib/admin-api/booking-requests"),
    dashboard: require("../../lib/admin-api/dashboard"),
    "email-import": require("../../lib/admin-api/email-import"),
    enquiries: require("../../lib/admin-api/enquiries"),
    itineraries: require("../../lib/admin-api/itineraries"),
    "itinerary-generate": require("../../lib/admin-api/itinerary-generate"),
    "itinerary-regenerate": require("../../lib/admin-api/itinerary-regenerate"),
    packages: require("../../lib/admin-api/packages"),
    "proposal-files": require("../../lib/admin-api/proposal-files"),
    "proposal-share": require("../../lib/admin-api/proposal-share")
};

module.exports = async function handler(req, res) {
    const route = req.query?.route;
    const operation = Array.isArray(route) ? route.join("/") : route;
    const operationHandler = typeof operation === "string" && !operation.includes("/")
        ? handlers[operation]
        : null;

    if (!operationHandler) {
        res.setHeader("Cache-Control", "private, no-store");
        return jsonResponse(res, 404, { error: "Staff API operation not found." });
    }

    return operationHandler(req, res);
};

module.exports.config = { api: { bodyParser: { sizeLimit: "50kb" } } };
