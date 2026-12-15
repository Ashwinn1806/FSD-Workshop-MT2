const mongoose = require('mongoose');

const VALID_ORDER_STATUSES = [
  'Pending',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

const orderItemSchema = new mongoose.Schema(
  {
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
    price: {
      type: Number,
      required: [true, 'price is required'],
      validate: {
        validator: (value) =>
          typeof value === 'number' && Number.isFinite(value) && value > 0,
        message: 'price must be greater than zero',
      },
    },
  },
  { _id: false }
);

/**
 * Order schema storing customer name, ordered product snapshots,
 * server-calculated totalAmount, orderStatus, and orderDate.
 */
const orderSchema = new mongoose.Schema({
  userName: {
    type: String,
    required: [true, 'userName is required'],
    trim: true,
  },
  products: {
    type: [orderItemSchema],
    validate: {
      validator: (items) => Array.isArray(items) && items.length > 0,
      message: 'Order must contain at least one product',
    },
  },
  totalAmount: {
    type: Number,
    required: [true, 'totalAmount is required'],
    validate: {
      validator: (value) =>
        typeof value === 'number' && Number.isFinite(value) && value > 0,
      message: 'totalAmount must be greater than zero',
    },
  },
  orderStatus: {
    type: String,
    enum: {
      values: VALID_ORDER_STATUSES,
      message: `orderStatus must be one of: ${VALID_ORDER_STATUSES.join(', ')}`,
    },
    default: 'Pending',
  },
  orderDate: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('Order', orderSchema);
