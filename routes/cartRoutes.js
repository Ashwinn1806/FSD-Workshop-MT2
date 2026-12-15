const express = require('express');
const mongoose = require('mongoose');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const { handleError, hasValidId } = require('../utils/routeHelpers');

const router = express.Router();

/**
 * Ensures the referenced product exists, is in stock, and has enough units
 * for the requested quantity. Sends 404/400 and returns false if unavailable.
 */
function checkAvailability(res, product, requestedQuantity) {
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return false;
  }
  if (product.stock <= 0) {
    res.status(400).json({ error: 'Product is out of stock' });
    return false;
  }
  if (requestedQuantity > product.stock) {
    res.status(400).json({
      error: `Insufficient stock. Available: ${product.stock}`,
    });
    return false;
  }
  return true;
}

// POST /api/cart — Add a product to cart
router.post('/', async (req, res) => {
  try {
    const { userName, productId, quantity } = req.body || {};

    if (productId !== undefined && productId !== null && !mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ error: 'Invalid productId format' });
    }

    const candidate = new Cart({ userName, productId, quantity });
    await candidate.validate();

    const product = await Product.findById(candidate.productId);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const existingItem = await Cart.findOne({
      userName: candidate.userName,
      productId: candidate.productId,
    });

    const newQuantity = existingItem
      ? existingItem.quantity + candidate.quantity
      : candidate.quantity;

    if (!checkAvailability(res, product, newQuantity)) return;

    if (existingItem) {
      existingItem.quantity = newQuantity;
      await existingItem.save();
      return res.status(200).json({
        message: 'Cart item quantity updated',
        cartItem: existingItem,
      });
    }

    await candidate.save();
    return res.status(201).json({
      message: 'Product added to cart',
      cartItem: candidate,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// GET /api/cart/:userName — Retrieve cart items of a user
router.get('/:userName', async (req, res) => {
  try {
    const userName = req.params.userName.trim();
    const items = await Cart.find({ userName })
      .populate('productId', 'productName category price stock')
      .sort({ addedAt: -1 });

    return res.status(200).json({
      userName,
      count: items.length,
      items,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// PUT /api/cart/:id — Update product quantity
router.put('/:id', async (req, res) => {
  if (!hasValidId(req, res, 'cart item ID')) return;

  try {
    const { quantity } = req.body || {};
    const cartItem = await Cart.findById(req.params.id);

    if (!cartItem) {
      return res.status(404).json({ error: 'Cart item not found' });
    }

    cartItem.quantity = quantity;
    await cartItem.validate();

    const product = await Product.findById(cartItem.productId);
    if (!checkAvailability(res, product, cartItem.quantity)) return;

    await cartItem.save();
    return res.status(200).json({
      message: 'Cart quantity updated successfully',
      cartItem,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// DELETE /api/cart/:id — Remove an item from cart
router.delete('/:id', async (req, res) => {
  if (!hasValidId(req, res, 'cart item ID')) return;

  try {
    const cartItem = await Cart.findByIdAndDelete(req.params.id);
    if (!cartItem) {
      return res.status(404).json({ error: 'Cart item not found' });
    }

    return res.status(200).json({
      message: 'Item removed from cart successfully',
      cartItem,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

module.exports = router;
