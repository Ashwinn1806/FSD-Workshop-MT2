const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const { app } = require('../server');

function isLocalMongoReachable() {
  return new Promise((resolve) => {
    const socket = net.connect(27017, '127.0.0.1', () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
  });
}

test('Order schema validation rules', async () => {
  const valid = new Order({
    userName: 'ashwin',
    products: [{ productId: new mongoose.Types.ObjectId(), quantity: 2, price: 25 }],
    totalAmount: 50,
  });
  await valid.validate();
  assert.equal(valid.orderStatus, 'Pending');
  assert.ok(valid.orderDate instanceof Date);

  const emptyOrder = new Order({ userName: 'ashwin', products: [], totalAmount: 50 });
  await assert.rejects(
    () => emptyOrder.validate(),
    (err) => err.errors.products.message === 'Order must contain at least one product'
  );

  const invalidStatus = new Order({
    userName: 'ashwin',
    products: [{ productId: new mongoose.Types.ObjectId(), quantity: 1, price: 10 }],
    totalAmount: 10,
    orderStatus: 'Unknown',
  });
  await assert.rejects(
    () => invalidStatus.validate(),
    (err) => Boolean(err.errors.orderStatus)
  );
});

test('Order API endpoints against MongoDB', async (t) => {
  if (!(await isLocalMongoReachable())) {
    t.skip('Local MongoDB is not running on 127.0.0.1:27017');
    return;
  }

  const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/ecommerce_db';
  await mongoose.connect(mongoUri);
  const server = app.listen(0);

  let productId;
  let orderId;

  t.after(async () => {
    if (orderId) await Order.findByIdAndDelete(orderId);
    if (productId) {
      await fetch(`http://127.0.0.1:${server.address().port}/api/products/${productId}`, {
        method: 'DELETE',
      });
    }
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const prodRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productName: 'Order Unit Test Headset',
      category: 'Electronics',
      price: 40,
      stock: 5,
    }),
  });
  assert.equal(prodRes.status, 201);
  productId = (await prodRes.json()).product._id;

  // Reject client totalAmount override & calculate automatically (2 * 40 = 80)
  const orderRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userName: 'ashwin',
      totalAmount: 1,
      products: [{ productId, quantity: 2 }],
    }),
  });
  assert.equal(orderRes.status, 201);
  const created = (await orderRes.json()).order;
  orderId = created._id;
  assert.equal(created.totalAmount, 80);
  assert.equal(created.orderStatus, 'Pending');

  // Stock reduced from 5 to 3
  const prodAfter = await (await fetch(`${baseUrl}/api/products/${productId}`)).json();
  assert.equal(prodAfter.product.stock, 3);

  // GET all orders with populated product details
  const listRes = await fetch(`${baseUrl}/api/orders`);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  const found = listBody.orders.find((o) => o._id === orderId);
  assert.ok(found);
  assert.equal(found.products[0].productId.productName, 'Order Unit Test Headset');

  // GET order by ID + invalid/missing checks
  assert.equal((await fetch(`${baseUrl}/api/orders/bad-id`)).status, 400);
  assert.equal(
    (await fetch(`${baseUrl}/api/orders/${new mongoose.Types.ObjectId()}`)).status,
    404
  );
  assert.equal((await fetch(`${baseUrl}/api/orders/${orderId}`)).status, 200);

  // PUT order status
  const badStatus = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderStatus: 'Invalid' }),
  });
  assert.equal(badStatus.status, 400);

  const goodStatus = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderStatus: 'Processing' }),
  });
  assert.equal(goodStatus.status, 200);
  assert.equal((await goodStatus.json()).order.orderStatus, 'Processing');
});
