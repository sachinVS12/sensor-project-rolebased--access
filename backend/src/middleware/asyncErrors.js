// Express 4 does not see an error thrown inside an async route handler: the promise is rejected, nobody catches it and the
// browser waits until it times out. The handlers here catch their own errors, but one that slips through (or a handler added
// later without try/catch) must still answer. This makes every handler's rejected promise go to next(err), which is how
// Express 5 works: errorHandler (middleware/security.js) then answers 500 JSON. Loaded once, before the routes.
const Layer = require("express/lib/router/layer");

if (!Layer.prototype.__asyncErrorsPatched) {
  const original = Layer.prototype.handle_request;
  Layer.prototype.handle_request = function handleRequest(req, res, next) {
    const fn = this.handle;
    if (fn.length > 3) return original.call(this, req, res, next);   // error handlers (err, req, res, next) stay as they are
    try {
      const result = fn(req, res, next);
      if (result && typeof result.then === "function") result.then(undefined, next);
    } catch (err) {
      next(err);
    }
    return undefined;
  };
  Layer.prototype.__asyncErrorsPatched = true;
}
