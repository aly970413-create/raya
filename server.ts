import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import Database from 'better-sqlite3';
import multer from 'multer';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, 'raya.db');
const db = new Database(dbPath);

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    description_ar TEXT,
    description_en TEXT,
    price REAL NOT NULL,
    category TEXT,
    image_url TEXT,
    stock INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_email TEXT,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    payment_details TEXT,
    shipping_cost REAL DEFAULT 0,
    total_amount REAL NOT NULL,
    status TEXT DEFAULT 'pending',
    confirmed INTEGER DEFAULT 0,
    items TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

const app = express();
app.use(express.json());

// Configure Multer for image uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir);
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ storage });

// Serve uploaded files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// API Routes
app.get('/api/products', (req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY created_at DESC').all();
  res.json(products);
});

app.post('/api/products', upload.single('image'), (req, res) => {
  const { name_ar, name_en, description_ar, description_en, price, category, stock } = req.body;
  const image_url = req.file ? `/uploads/${req.file.filename}` : req.body.image_url;

  const info = db.prepare(`
    INSERT INTO products (name_ar, name_en, description_ar, description_en, price, category, image_url, stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(name_ar, name_en, description_ar, description_en, price, category, image_url, stock || 0);

  res.json({ id: info.lastInsertRowid });
});

app.put('/api/products/:id', upload.single('image'), (req, res) => {
  const { id } = req.params;
  const { name_ar, name_en, description_ar, description_en, price, category, stock } = req.body;
  let image_url = req.body.image_url;
  if (req.file) {
    image_url = `/uploads/${req.file.filename}`;
  }

  db.prepare(`
    UPDATE products 
    SET name_ar = ?, name_en = ?, description_ar = ?, description_en = ?, price = ?, category = ?, image_url = ?, stock = ?
    WHERE id = ?
  `).run(name_ar, name_en, description_ar, description_en, price, category, image_url, stock || 0, id);

  res.json({ success: true });
});

app.delete('/api/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

app.get('/api/orders', (req, res) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  res.json(orders);
});

app.post('/api/orders', (req, res) => {
  const { 
    customer_name, customer_phone, customer_email, address, city, 
    payment_method, payment_details, shipping_cost, total_amount, items 
  } = req.body;

  const info = db.prepare(`
    INSERT INTO orders (
      customer_name, customer_phone, customer_email, address, city, 
      payment_method, payment_details, shipping_cost, total_amount, items
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    customer_name, customer_phone, customer_email, address, city, 
    payment_method, payment_details, shipping_cost, total_amount, JSON.stringify(items)
  );

  res.json({ id: info.lastInsertRowid });
});

app.patch('/api/orders/:id/confirm', (req, res) => {
  const { confirmed } = req.body;
  db.prepare('UPDATE orders SET confirmed = ? WHERE id = ?').run(confirmed ? 1 : 0, req.params.id);
  res.json({ success: true });
});

app.get('/api/stats', (req, res) => {
  const totalRevenue = db.prepare('SELECT SUM(total_amount) as total FROM orders WHERE confirmed = 1').get();
  const totalOrders = db.prepare('SELECT COUNT(*) as count FROM orders').get();
  const totalProducts = db.prepare('SELECT COUNT(*) as count FROM products').get();
  
  // Simple daily revenue for the last 7 days
  const dailyRevenue = db.prepare(`
    SELECT date(created_at) as date, SUM(total_amount) as amount 
    FROM orders 
    WHERE confirmed = 1 
    GROUP BY date(created_at) 
    ORDER BY date DESC 
    LIMIT 7
  `).all();

  res.json({
    totalRevenue: totalRevenue.total || 0,
    totalOrders: totalOrders.count,
    totalProducts: totalProducts.count,
    dailyRevenue: dailyRevenue.reverse()
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
