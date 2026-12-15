const mongoose = require('mongoose');

/**
 * Translates Mongoose validation and cast errors into clean 400 responses,
 * falling back to 500 for unexpected failures.
 */
function handleError(res, err) {
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({
      error: details.join(', '),
      details,
    });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({
      error: `Invalid value for ${err.path}`,
    });
  }

  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
}

/**
 * Checks whether a route :id parameter is a valid MongoDB ObjectId.
 */
function hasValidId(req, res, label = 'ID') {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ error: `Invalid ${label} format` });
    return false;
  }
  return true;
}

module.exports = { handleError, hasValidId };
