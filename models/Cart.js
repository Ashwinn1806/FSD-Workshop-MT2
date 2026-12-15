const mongoose = require('mongoose');

/**
 * Cart schema representing an item added by a user, linked to a Product document.
 */
const cartSchema = new mongoose.Schema({
  userName: {
    type: String,
    required: [true, 'userName is required'],
    trim: true,
  },
  productId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: [true, 'productId is required'],
  },
  quantity: {
    type: Number,
    required: [true, 'quantity is required'],
    validate: {
      validator: (value) =>
        typeof value === 'number' && Number.isInteger(value) && value >= 1,
      message: 'quantity must be a whole number of at least 1',
    },
  },
  addedAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('Cart', cartSchema);
