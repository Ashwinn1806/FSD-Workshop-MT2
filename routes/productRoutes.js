const express = require('express');
const Product = require('../models/Product');
const { handleError, hasValidId } = require('../utils/routeHelpers');

const router = express.Router();

const UPDATABLE_FIELDS = ['productName', 'category', 'price', 'stock', 'description'];

// POST /api/products — Add a product
router.post('/', async (req, res) => {
  try {
    const { productName, category, price, stock, description } = req.body || {};
    const product = await Product.create({
      productName,
      category,
      price,
      stock,
      description,
    });

    return res.status(201).json({
      message: 'Product created successfully',
      product,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// GET /api/products — Retrieve all products
router.get('/', async (req, res) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 });
    return res.status(200).json({
      count: products.length,
      products,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// GET /api/products/:id — Retrieve product by ID
router.get('/:id', async (req, res) => {
  if (!hasValidId(req, res, 'product ID')) return;

  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    return res.status(200).json({ product });
  } catch (err) {
    return handleError(res, err);
  }
});

// PUT /api/products/:id — Update product
router.put('/:id', async (req, res) => {
  if (!hasValidId(req, res, 'product ID')) return;

  try {
    const body = req.body || {};
    const updates = {};

    for (const field of UPDATABLE_FIELDS) {
      if (Object.hasOwn(body, field)) {
        updates[field] = body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: 'Provide at least one valid product field to update',
      });
    }

    const product = await Product.findByIdAndUpdate(req.params.id, updates, {
      returnDocument: 'after',
      runValidators: true,
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    return res.status(200).json({
      message: 'Product updated successfully',
      product,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// DELETE /api/products/:id — Delete product
router.delete('/:id', async (req, res) => {
  if (!hasValidId(req, res, 'product ID')) return;

  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    return res.status(200).json({
      message: 'Product deleted successfully',
      product,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

module.exports = router;
