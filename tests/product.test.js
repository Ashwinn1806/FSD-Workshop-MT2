const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const { app } = require('../server');

test('Product schema validation rules', async () => {
  const valid = new Product({
    productName: 'Mechanical Keyboard',
    category: 'Electronics',
    price: 79.99,
  });
  await valid.validate();
  assert.equal(valid.stock, 0);
  assert.equal(valid.description, '');
  assert.ok(valid.createdAt instanceof Date);

  const missingRequired = new Product({ price: 10 });
  await assert.rejects(
    () => missingRequired.validate(),
    (err) => Boolean(err.errors.productName && err.errors.category)
  );

  const zeroPrice = new Product({
    productName: 'Mouse',
    category: 'Electronics',
    price: 0,
  });
  await assert.rejects(
    () => zeroPrice.validate(),
    (err) => err.errors.price.message === 'price must be greater than zero'
  );

  const negativeStock = new Product({
    productName: 'Mouse',
    category: 'Electronics',
    price: 25,
    stock: -3,
  });
  await assert.rejects(
    () => negativeStock.validate(),
    (err) => err.errors.stock.message === 'stock cannot be negative'
  );

  const nullStock = new Product({
    productName: 'Mouse',
    category: 'Electronics',
    price: 25,
    stock: null,
  });
  await assert.rejects(
    () => nullStock.validate(),
    (err) => err.errors.stock.message === 'stock cannot be negative'
  );
});

test('Product API routes (in-memory store backing Mongoose model methods)', async (t) => {
  const store = new Map();

  // Stub Mongoose model static methods so routes can be tested without a live MongoDB server.
  // Real Mongoose schema validation still runs on create and update.
  const originals = {
    create: Product.create,
    find: Product.find,
    findById: Product.findById,
    findByIdAndUpdate: Product.findByIdAndUpdate,
    findByIdAndDelete: Product.findByIdAndDelete,
  };

  t.after(() => {
    Object.assign(Product, originals);
  });

  Product.create = async (data) => {
    const doc = new Product(data);
    await doc.validate();
    const obj = doc.toObject();
    store.set(String(obj._id), obj);
    return obj;
  };

  Product.find = () => ({
    sort: async () => [...store.values()].reverse(),
  });

  Product.findById = async (id) => store.get(String(id)) || null;

  Product.findByIdAndUpdate = async (id, updates) => {
    const existing = store.get(String(id));
    if (!existing) return null;
    const merged = new Product({ ...existing, ...updates });
    await merged.validate();
    const obj = merged.toObject();
    store.set(String(id), obj);
    return obj;
  };

  Product.findByIdAndDelete = async (id) => {
    const existing = store.get(String(id)) || null;
    store.delete(String(id));
    return existing;
  };

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // Health check
  const healthRes = await fetch(`${baseUrl}/`);
  assert.equal(healthRes.status, 200);

  // POST validation failure
  const badCreate = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productName: '', price: 0, stock: -1 }),
  });
  assert.equal(badCreate.status, 400);
  const badCreateBody = await badCreate.json();
  assert.match(badCreateBody.error, /productName is required/);
  assert.match(badCreateBody.error, /price must be greater than zero/);
  assert.match(badCreateBody.error, /stock cannot be negative/);

  // POST success
  const createRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productName: 'USB-C Hub',
      category: 'Accessories',
      price: 45,
      stock: 12,
      description: '7-in-1 aluminum adapter',
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).product;
  assert.equal(created.productName, 'USB-C Hub');

  // GET all
  const listRes = await fetch(`${baseUrl}/api/products`);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.count, 1);

  // GET by invalid ID
  const badIdRes = await fetch(`${baseUrl}/api/products/not-an-object-id`);
  assert.equal(badIdRes.status, 400);

  // GET by missing valid ID
  const missingId = new mongoose.Types.ObjectId();
  const notFoundRes = await fetch(`${baseUrl}/api/products/${missingId}`);
  assert.equal(notFoundRes.status, 404);

  // GET by existing ID
  const getOneRes = await fetch(`${baseUrl}/api/products/${created._id}`);
  assert.equal(getOneRes.status, 200);
  assert.equal((await getOneRes.json()).product.category, 'Accessories');

  // PUT empty body
  const emptyPutRes = await fetch(`${baseUrl}/api/products/${created._id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(emptyPutRes.status, 400);

  // PUT invalid price
  const invalidPutRes = await fetch(`${baseUrl}/api/products/${created._id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ price: -5 }),
  });
  assert.equal(invalidPutRes.status, 400);

  // PUT valid update
  const putRes = await fetch(`${baseUrl}/api/products/${created._id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ price: 39.5, stock: 20 }),
  });
  assert.equal(putRes.status, 200);
  const updated = (await putRes.json()).product;
  assert.equal(updated.price, 39.5);
  assert.equal(updated.stock, 20);

  // DELETE missing
  const delMissingRes = await fetch(`${baseUrl}/api/products/${missingId}`, {
    method: 'DELETE',
  });
  assert.equal(delMissingRes.status, 404);

  // DELETE existing
  const delRes = await fetch(`${baseUrl}/api/products/${created._id}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200);

  // Malformed JSON payload -> 400
  const badJsonRes = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"productName": ',
  });
  assert.equal(badJsonRes.status, 400);

  // Unknown route -> 404
  const unknownRes = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(unknownRes.status, 404);
});
