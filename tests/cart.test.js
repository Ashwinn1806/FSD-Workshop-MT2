const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const { app } = require('../server');

test('Cart schema validation rules', async () => {
  const valid = new Cart({
    userName: 'ashwin',
    productId: new mongoose.Types.ObjectId(),
    quantity: 2,
  });
  await valid.validate();
  assert.ok(valid.addedAt instanceof Date);

  const missingFields = new Cart({});
  await assert.rejects(
    () => missingFields.validate(),
    (err) => Boolean(err.errors.userName && err.errors.productId && err.errors.quantity)
  );

  const zeroQty = new Cart({
    userName: 'ashwin',
    productId: new mongoose.Types.ObjectId(),
    quantity: 0,
  });
  await assert.rejects(
    () => zeroQty.validate(),
    (err) => err.errors.quantity.message === 'quantity must be a whole number of at least 1'
  );

  const decimalQty = new Cart({
    userName: 'ashwin',
    productId: new mongoose.Types.ObjectId(),
    quantity: 1.5,
  });
  await assert.rejects(
    () => decimalQty.validate(),
    (err) => err.errors.quantity.message === 'quantity must be a whole number of at least 1'
  );
});

test('Shopping Cart API routes (in-memory store backing Mongoose methods)', async (t) => {
  const productId = new mongoose.Types.ObjectId();
  const outOfStockId = new mongoose.Types.ObjectId();
  const sampleProduct = {
    _id: productId,
    productName: 'Wireless Mouse',
    category: 'Electronics',
    price: 29.99,
    stock: 5,
  };
  const outOfStockProduct = {
    _id: outOfStockId,
    productName: 'Sold Out Item',
    category: 'Electronics',
    price: 19.99,
    stock: 0,
  };
  const cartStore = new Map();

  const originals = {
    productFindById: Product.findById,
    cartFindOne: Cart.findOne,
    cartFind: Cart.find,
    cartFindById: Cart.findById,
    cartFindByIdAndDelete: Cart.findByIdAndDelete,
    cartProtoSave: Cart.prototype.save,
  };

  t.after(() => {
    Product.findById = originals.productFindById;
    Cart.findOne = originals.cartFindOne;
    Cart.find = originals.cartFind;
    Cart.findById = originals.cartFindById;
    Cart.findByIdAndDelete = originals.cartFindByIdAndDelete;
    Cart.prototype.save = originals.cartProtoSave;
  });

  Product.findById = async (id) => {
    if (String(id) === String(productId)) return sampleProduct;
    if (String(id) === String(outOfStockId)) return outOfStockProduct;
    return null;
  };

  Cart.prototype.save = async function () {
    const obj = this.toObject();
    cartStore.set(String(obj._id), obj);
    return this;
  };

  Cart.findOne = async ({ userName, productId: pid }) => {
    for (const item of cartStore.values()) {
      if (item.userName === userName && String(item.productId) === String(pid)) {
        return new Cart(item);
      }
    }
    return null;
  };

  Cart.find = ({ userName }) => {
    const matches = [...cartStore.values()]
      .filter((item) => item.userName === userName)
      .map((item) => ({
        ...item,
        productId: String(item.productId) === String(productId) ? sampleProduct : item.productId,
      }));
    return {
      populate() {
        return this;
      },
      sort: async () => matches.reverse(),
    };
  };

  Cart.findById = async (id) => {
    const item = cartStore.get(String(id));
    return item ? new Cart(item) : null;
  };

  Cart.findByIdAndDelete = async (id) => {
    const item = cartStore.get(String(id)) || null;
    cartStore.delete(String(id));
    return item;
  };

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // POST invalid productId -> 400
  const badPid = await fetch(`${baseUrl}/api/cart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userName: 'ashwin', productId: 'bad-id', quantity: 1 }),
  });
  assert.equal(badPid.status, 400);

  // POST missing product -> 404
  const missingProd = await fetch(`${baseUrl}/api/cart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userName: 'ashwin',
      productId: new mongoose.Types.ObjectId(),
      quantity: 1,
    }),
  });
  assert.equal(missingProd.status, 404);

  // POST out of stock -> 400
  const oosRes = await fetch(`${baseUrl}/api/cart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userName: 'ashwin', productId: outOfStockId, quantity: 1 }),
  });
  assert.equal(oosRes.status, 400);
  assert.equal((await oosRes.json()).error, 'Product is out of stock');

  // POST exceeding stock -> 400
  const overStock = await fetch(`${baseUrl}/api/cart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userName: 'ashwin', productId, quantity: 6 }),
  });
  assert.equal(overStock.status, 400);

  // POST valid add -> 201
  const addRes = await fetch(`${baseUrl}/api/cart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userName: 'ashwin', productId, quantity: 2 }),
  });
  assert.equal(addRes.status, 201);
  const addedItem = (await addRes.json()).cartItem;
  assert.equal(addedItem.quantity, 2);

  // POST same product again -> increments quantity (200)
  const addAgain = await fetch(`${baseUrl}/api/cart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userName: 'ashwin', productId, quantity: 2 }),
  });
  assert.equal(addAgain.status, 200);
  assert.equal((await addAgain.json()).cartItem.quantity, 4);

  // GET user's cart -> 200
  const getRes = await fetch(`${baseUrl}/api/cart/ashwin`);
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.count, 1);
  assert.equal(getBody.items[0].productId.productName, 'Wireless Mouse');

  // PUT invalid cart item ID -> 400
  const badCartId = await fetch(`${baseUrl}/api/cart/not-an-id`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: 3 }),
  });
  assert.equal(badCartId.status, 400);

  // PUT invalid quantity (0) -> 400
  const zeroPut = await fetch(`${baseUrl}/api/cart/${addedItem._id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: 0 }),
  });
  assert.equal(zeroPut.status, 400);

  // PUT quantity exceeding stock -> 400
  const overPut = await fetch(`${baseUrl}/api/cart/${addedItem._id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: 99 }),
  });
  assert.equal(overPut.status, 400);

  // PUT valid quantity -> 200
  const putRes = await fetch(`${baseUrl}/api/cart/${addedItem._id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: 5 }),
  });
  assert.equal(putRes.status, 200);
  assert.equal((await putRes.json()).cartItem.quantity, 5);

  // DELETE missing -> 404
  const delMissing = await fetch(`${baseUrl}/api/cart/${new mongoose.Types.ObjectId()}`, {
    method: 'DELETE',
  });
  assert.equal(delMissing.status, 404);

  // DELETE existing -> 200
  const delRes = await fetch(`${baseUrl}/api/cart/${addedItem._id}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200);
});
