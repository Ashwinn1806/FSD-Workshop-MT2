const mongoose = require('mongoose');

/**
 * Product schema defining fields, types, defaults, and validation rules
 * for the e-commerce product catalog.
 */
const productSchema = new mongoose.Schema({
  productName: {
    type: String,
    required: [true, 'productName is required'],
    trim: true,
  },
  category: {
    type: String,
    required: [true, 'category is required'],
    trim: true,
  },
  price: {
    type: Number,
    required: [true, 'price is required'],
    validate: {
      validator: (value) => typeof value === 'number' && Number.isFinite(value) && value > 0,
      message: 'price must be greater than zero',
    },
  },
  stock: {
    type: Number,
    default: 0,
    validate: {
      validator: (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
      message: 'stock cannot be negative',
    },
  },
  description: {
    type: String,
    trim: true,
    default: '',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('Product', productSchema);
