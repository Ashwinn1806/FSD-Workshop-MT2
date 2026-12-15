const express = require('express');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { handleError, hasValidId } = require('../utils/routeHelpers');

const router = express.Router();

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isUnsupportedTransactionError(err) {
  return (
    err?.code === 20 ||
    /Transaction numbers are only allowed on a replica set/i.test(err?.message || '')
  );
}

/**
 * Validates requested order items and merges duplicate productIds
 * so stock checks account for the combined quantity.
 */
function normalizeRequestedItems(products) {
  if (!Array.isArray(products) || products.length === 0) {
    throw httpError(400, 'products must be a non-empty array');
  }

  const merged = new Map();

  for (const item of products) {
    if (!item || !item.productId) {
      throw httpError(400, 'Each product entry must include productId');
    }
    if (!mongoose.isValidObjectId(item.productId)) {
      throw httpError(400, `Invalid productId format: ${item.productId}`);
    }

    const qty = Number(item.quantity);
    if (
      item.quantity === undefined ||
      item.quantity === null ||
      item.quantity === '' ||
      typeof item.quantity === 'boolean' ||
      !Number.isInteger(qty) ||
      qty < 1
    ) {
      throw httpError(400, 'Each product quantity must be a whole number of at least 1');
    }

    const key = String(item.productId);
    merged.set(key, (merged.get(key) || 0) + qty);
  }

  return Array.from(merged, ([productId, quantity]) => ({ productId, quantity }));
}

/**
 * Verifies product availability, deducts stock, calculates totalAmount,
 * and saves the order. Rolls back decremented stock when running without a session.
 */
async function executeOrderPlacement(userName, items, session) {
  const decremented = [];
  const orderItems = [];
  let totalAmount = 0;

  try {
    for (const { productId, quantity } of items) {
      const product = await Product.findById(productId).session(session);
      if (!product) {
        throw httpError(404, `Product not found: ${productId}`);
      }
      if (product.stock <= 0) {
        throw httpError(400, `Product "${product.productName}" is out of stock`);
      }
      if (quantity > product.stock) {
        throw httpError(
          400,
          `Insufficient stock for "${product.productName}". Available: ${product.stock}`
        );
      }

      const updated = await Product.findOneAndUpdate(
        { _id: product._id, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { returnDocument: 'after', session }
      );

      if (!updated) {
        throw httpError(400, `Insufficient stock for "${product.productName}"`);
      }

      decremented.push({ productId: product._id, quantity });
      orderItems.push({
        productId: product._id,
        quantity,
        price: product.price,
      });
      totalAmount += product.price * quantity;
    }

    const order = new Order({
      userName,
      products: orderItems,
      totalAmount: Math.round(totalAmount * 100) / 100,
    });

    await order.save({ session });
    return order;
  } catch (err) {
    // On standalone MongoDB (no transaction session), restore any deducted stock
    if (!session && decremented.length > 0) {
      for (const entry of decremented) {
        await Product.updateOne(
          { _id: entry.productId },
          { $inc: { stock: entry.quantity } }
        );
      }
    }
    throw err;
  }
}

// POST /api/orders — Place a new order
router.post('/', async (req, res) => {
  try {
    const { userName, products } = req.body || {};
    if (typeof userName !== 'string' || !userName.trim()) {
      return res.status(400).json({ error: 'userName is required' });
    }

    const items = normalizeRequestedItems(products);
    const trimmedUser = userName.trim();

    let order;
    const session = await mongoose.startSession();
    try {
      session.startTransaction();
      order = await executeOrderPlacement(trimmedUser, items, session);
      await session.commitTransaction();
    } catch (txErr) {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }
      if (isUnsupportedTransactionError(txErr)) {
        // Standalone MongoDB fallback with atomic conditional stock updates + rollback
        order = await executeOrderPlacement(trimmedUser, items, null);
      } else {
        throw txErr;
      }
    } finally {
      await session.endSession();
    }

    return res.status(201).json({
      message: 'Order placed successfully',
      order,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    return handleError(res, err);
  }
});

// GET /api/orders — Retrieve all orders
router.get('/', async (req, res) => {
  try {
    const orders = await Order.find()
      .populate('products.productId', 'productName category price stock')
      .sort({ orderDate: -1 });

    return res.status(200).json({
      count: orders.length,
      orders,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// GET /api/orders/:id — Retrieve a specific order by ID
router.get('/:id', async (req, res) => {
  if (!hasValidId(req, res, 'order ID')) return;

  try {
    const order = await Order.findById(req.params.id).populate(
      'products.productId',
      'productName category price stock'
    );

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    return res.status(200).json({ order });
  } catch (err) {
    return handleError(res, err);
  }
});

// PUT /api/orders/:id/status — Update the status of an existing order
router.put('/:id/status', async (req, res) => {
  if (!hasValidId(req, res, 'order ID')) return;

  try {
    const { orderStatus } = req.body || {};
    if (typeof orderStatus !== 'string' || !orderStatus.trim()) {
      return res.status(400).json({ error: 'orderStatus is required' });
    }

    const order = await Order.findByIdAndUpdate(
      req.params.id,
      { orderStatus: orderStatus.trim() },
      { returnDocument: 'after', runValidators: true }
    ).populate('products.productId', 'productName category price stock');

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    return res.status(200).json({
      message: 'Order status updated successfully',
      order,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

module.exports = router;
