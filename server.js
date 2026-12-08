const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const path = require('path');
const ExcelJS = require('exceljs');

const app = express();
const PORT = process.env.PORT || 3000;

// Trust first proxy (Required for secure cookies on Render/Heroku/Vercel)
app.set('trust proxy', 1);

// Part Type Ordering Helpers
const PART_TYPE_ORDER = [
  'cpu',
  'motherboard',
  'ram',
  'ssd',
  'hdd',
  'case',
  'monitor',
  'keyboard',
  'mouse',
  'ups',
  'printer'
];

function getPartTypeRank(itemType) {
  const normalized = String(itemType || '').trim().toLowerCase();
  if (normalized === 'storage') return PART_TYPE_ORDER.indexOf('ssd');
  if (normalized === 'casing') return PART_TYPE_ORDER.indexOf('case');
  const idx = PART_TYPE_ORDER.indexOf(normalized);
  return idx === -1 ? PART_TYPE_ORDER.length : idx;
}

function sortPartsByType(partsList) {
  return [...(partsList || [])].sort((a, b) => {
    const rankA = getPartTypeRank(a.item_type);
    const rankB = getPartTypeRank(b.item_type);
    if (rankA !== rankB) return rankA - rankB;
    return String(a.item_type || '').localeCompare(String(b.item_type || ''), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  });
}

// 1. Connect to MongoDB Atlas
const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://goldlabelmis_db_user:YOUR_ACTUAL_PASSWORD@cluster0.di3lhnm.mongodb.net/computer_inventory?retryWrites=true&w=majority';

mongoose.connect(MONGO_URI)
  .then(() => console.log('🍃 Connected to MongoDB Atlas'))
  .catch(err => console.error('❌ MongoDB Connection Error:', err));

// 2. Mongoose Schemas & Models
const PartSchema = new mongoose.Schema({
  item_type: String,
  brand: String,
  model: String,
  specs: String,
  serial_number: String,
  date_purchased: String
});

const RepairSchema = new mongoose.Schema({
  log_date: String,
  item: String,
  description: String,
  remarks: String
});

const ComputerSchema = new mongoose.Schema({
  property_name: { type: String, required: true },
  property_code: { type: String, required: true },
  location: String,
  department: String,
  drp1: String,
  drp2: String,
  parts: [PartSchema],
  history: [RepairSchema]
});

const TechnicianSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true }
});

// Refill History Sub-Schema Entry Definition
const RefillHistorySchema = new mongoose.Schema({
  workstation: String,
  amount: Number,
  date: String
});

// Updated Spare Part Schema with Color Field, Floating-Point Quantity tracking & Refill Logs History
const SparePartSchema = new mongoose.Schema({
  item_type: { type: String, required: true },
  brand: String,
  model: String,
  specs: String,
  serial_number: String,
  color: { type: String, default: '' }, // For Ink colors (Black, Magenta, Cyan, Yellow)
  quantity: { type: Number, default: 1, min: 0 }, // Supports decimals (e.g., 0.5, 4.5) with a 0 floor guardrail
  status: { type: String, enum: ['Available', 'In Use', 'Defective'], default: 'Available' },
  refillHistory: [RefillHistorySchema], // Tracks workstation refill logs
  date_added: { type: Date, default: Date.now }
});

const Computer = mongoose.model('Computer', ComputerSchema);
const Technician = mongoose.model('Technician', TechnicianSchema);
const SparePart = mongoose.model('SparePart', SparePartSchema);

// Express Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static assets from 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'super-secret-inventory-key',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax'
  }
}));

// Admin-Only Authorization Middleware
const requireAdmin = (req, res, next) => {
  if (req.session && req.session.user && req.session.user.role === 'administrator') {
    return next();
  }
  return res.status(403).json({ error: 'Forbidden. Admin privileges required.' });
};

/* --- AUTH ROUTES --- */
app.get('/api/auth/me', (req, res) => res.json({ user: req.session.user || null }));

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  if (username === 'GLMis' && password === 'GLDOREEN2026') {
    req.session.user = { username: 'GLMis', role: 'administrator' };
    return res.json({ success: true, user: req.session.user });
  }
  res.status(401).json({ error: 'Invalid credentials' });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ success: true }));
});

/* --- DASHBOARD STATS --- */
app.get('/api/dashboard/stats', async (req, res) => {
  try {
    const computers = await Computer.find();
    const totalTechs = await Technician.countDocuments();
    const totalSpares = await SparePart.countDocuments();
    let totalParts = 0;
    let totalRepairs = 0;

    computers.forEach(c => {
      totalParts += (c.parts || []).length;
      totalRepairs += (c.history || []).length;
    });

    res.json({ totalComputers: computers.length, totalParts, totalRepairs, totalTechs, totalSpares });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* --- EXPORT EXCEL (.XLSX) OPTIMIZED FOR PRINT --- */
app.get('/api/export/excel', requireAdmin, async (req, res) => {
  try {
    const { computerId } = req.query;

    let query = {};
    if (computerId && computerId !== 'ALL') {
      query = { _id: computerId };
    }

    const computers = await Computer.find(query);

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Computer Inventory');

    // Page setup optimized for Landscape printing
    worksheet.pageSetup = {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.2, right: 0.2, top: 0.25, bottom: 0.25, header: 0, footer: 0 }
    };

    // Compact Column Widths
    worksheet.columns = [
      { header: 'No.', key: 'no', width: 4 },
      { header: 'Computer Code', key: 'code', width: 14 },
      { header: 'Computer Name', key: 'name', width: 12 },
      { header: 'Location', key: 'location', width: 16 },
      { header: 'Department', key: 'department', width: 10 },
      { header: 'DRP1', key: 'drp1', width: 12 },
      { header: 'DRP2', key: 'drp2', width: 12 },
      { header: 'System Unit Components (CPU, Motherboard, RAM, SSD, HDD, Case)', key: 'system_components', width: 34 },
      { header: 'Monitor', key: 'monitor', width: 22 },
      { header: 'Keyboard', key: 'keyboard', width: 22 },
      { header: 'Mouse', key: 'mouse', width: 22 },
      { header: 'UPS', key: 'ups', width: 24 },
      { header: 'Remarks', key: 'remarks', width: 12 }
    ];

    // Header Row Styling (Dark Blue Theme)
    const headerRow = worksheet.getRow(1);
    headerRow.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: '1F4E79' }
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    headerRow.height = 28;

    // Formatter for System Unit Components Column
    const formatSystemComponent = (part) => {
      if (!part) return '';
      const type = part.item_type ? `${part.item_type.toUpperCase()}: ` : '';
      const brandModel = `${part.brand || ''} ${part.model || ''}`.trim();
      const specs = part.specs ? ` [${part.specs}]` : '';
      const serial = part.serial_number ? ` (SN: ${part.serial_number})` : '';
      return `${type}${brandModel}${specs}${serial}`.trim();
    };

    // Explicit Label Formatter for Peripheral Columns (Monitor, Keyboard, Mouse, UPS)
    const formatPeripheralWithLabels = (part) => {
      if (!part) return '';
      const lines = [];

      if (part.brand) lines.push(`BRAND: ${part.brand.trim()}`);
      if (part.model) lines.push(`MODEL: ${part.model.trim()}`);
      if (part.specs) lines.push(`SPECS: ${part.specs.trim()}`);
      if (part.serial_number) lines.push(`SN: ${part.serial_number.trim()}`);

      if (lines.length === 0) {
        const fallback = `${part.brand || ''} ${part.model || ''}`.trim();
        if (fallback) lines.push(fallback);
      }

      return lines.join('\n');
    };

    computers.forEach((c, compIndex) => {
      const parts = sortPartsByType(c.parts || []);

      // Core system components sorted in CPU -> Motherboard -> RAM -> SSD -> HDD -> Case order
      const systemTypes = ['cpu', 'motherboard', 'ram', 'ssd', 'hdd', 'case', 'casing', 'storage'];
      const systemParts = parts.filter(p => systemTypes.includes((p.item_type || '').toLowerCase()));
      const systemComponentsSummary = systemParts.map(formatSystemComponent).join('\n');

      // Peripherals
      const monitorParts = parts.filter(p => (p.item_type || '').toLowerCase() === 'monitor');
      const keyboardParts = parts.filter(p => (p.item_type || '').toLowerCase() === 'keyboard');
      const mouseParts = parts.filter(p => (p.item_type || '').toLowerCase() === 'mouse');
      const upsParts = parts.filter(p => (p.item_type || '').toLowerCase() === 'ups');

      const monitorText = monitorParts.map(formatPeripheralWithLabels).join('\n---\n');
      const keyboardText = keyboardParts.map(formatPeripheralWithLabels).join('\n---\n');
      const mouseText = mouseParts.map(formatPeripheralWithLabels).join('\n---\n');
      const upsText = upsParts.map(formatPeripheralWithLabels).join('\n---\n');

      const row = worksheet.addRow({
        no: compIndex + 1,
        code: c.property_code || '',
        name: c.property_name || '',
        location: c.location || '',
        department: c.department || '',
        drp1: c.drp1 || '',
        drp2: c.drp2 || '',
        system_components: systemComponentsSummary || '',
        monitor: monitorText,
        keyboard: keyboardText,
        mouse: mouseText,
        ups: upsText,
        remarks: ''
      });

      const maxLines = Math.max(
        systemParts.length,
        monitorParts.length * 3,
        keyboardParts.length * 3,
        mouseParts.length * 3,
        upsParts.length * 3,
        1
      );
      row.height = Math.max(24, maxLines * 11);

      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Calibri', size: 7.5 };
        
        const isLeftAligned = colNumber === 8;
        cell.alignment = { 
          vertical: 'middle', 
          horizontal: isLeftAligned ? 'left' : 'center', 
          wrapText: true 
        };

        cell.border = {
          top: { style: 'thin', color: { argb: '000000' } },
          bottom: { style: 'thin', color: { argb: '000000' } },
          left: { style: 'thin', color: { argb: '000000' } },
          right: { style: 'thin', color: { argb: '000000' } }
        };
      });
    });

    let filename = 'inventory_report.xlsx';
    if (computers.length === 1 && computers[0].property_name) {
      const sanitizedName = computers[0].property_name.replace(/[^a-z0-9]/gi, '_').toLowerCase();
      filename = `${sanitizedName}_report.xlsx`;
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Export Error:', err);
    res.status(500).send('Export failed');
  }
});

/* --- INVENTORY / COMPUTERS ROUTES --- */
app.get('/api/inventory', async (req, res) => {
  const data = await Computer.find();
  res.json(data);
});

app.post('/api/computers', requireAdmin, async (req, res) => {
  const comp = new Computer(req.body);
  await comp.save();
  res.status(201).json(comp);
});

app.put('/api/computers/:id', requireAdmin, async (req, res) => {
  const comp = await Computer.findByIdAndUpdate(req.params.id, req.body, { new: true });
  res.json(comp);
});

app.delete('/api/computers/:id', requireAdmin, async (req, res) => {
  await Computer.findByIdAndDelete(req.params.id);
  res.json({ success: true });
});

/* --- SPARE PARTS ROUTES --- */
app.get('/api/spares', async (req, res) => {
  try {
    const spares = await SparePart.find().sort({ date_added: -1 });
    res.json(spares);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/spares', requireAdmin, async (req, res) => {
  try {
    const spare = new SparePart(req.body);
    await spare.save();
    res.status(201).json(spare);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/spares/:id', requireAdmin, async (req, res) => {
  try {
    const spare = await SparePart.findByIdAndUpdate(req.params.id, req.body, { new: true });
    res.json(spare);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/spares/:id', requireAdmin, async (req, res) => {
  try {
    await SparePart.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* --- PARTS / COMPONENTS ROUTES --- */
app.post('/api/components', requireAdmin, async (req, res) => {
  const { computer_id, ...partData } = req.body;
  const comp = await Computer.findById(computer_id);
  if (!comp) return res.status(404).json({ error: 'Computer not found' });

  comp.parts.push(partData);
  await comp.save();
  res.status(201).json(comp);
});

app.put('/api/components/:id', requireAdmin, async (req, res) => {
  const comp = await Computer.findOne({ 'parts._id': req.params.id });
  if (!comp) return res.status(404).json({ error: 'Part not found' });

  const part = comp.parts.id(req.params.id);
  Object.assign(part, req.body);
  await comp.save();
  res.json(part);
});

app.delete('/api/components/:id', requireAdmin, async (req, res) => {
  await Computer.updateOne(
    { 'parts._id': req.params.id },
    { $pull: { parts: { _id: req.params.id } } }
  );
  res.json({ success: true });
});

/* --- REPAIR LOGS ROUTES --- */
app.post('/api/repair-logs', requireAdmin, async (req, res) => {
  const { computer_id, ...logData } = req.body;
  const comp = await Computer.findById(computer_id);
  if (!comp) return res.status(404).json({ error: 'Computer not found' });

  comp.history.push(logData);
  await comp.save();
  res.status(201).json(comp);
});

app.put('/api/repair-logs/:id', requireAdmin, async (req, res) => {
  const comp = await Computer.findOne({ 'history._id': req.params.id });
  if (!comp) return res.status(404).json({ error: 'Repair log not found' });

  const log = comp.history.id(req.params.id);
  Object.assign(log, req.body);
  await comp.save();
  res.json(log);
});

app.delete('/api/repair-logs/:id', requireAdmin, async (req, res) => {
  await Computer.updateOne(
    { 'history._id': req.params.id },
    { $pull: { history: { _id: req.params.id } } }
  );
  res.json({ success: true });
});

/* --- TECHNICIANS ROUTES --- */
app.get('/api/technicians', async (req, res) => {
  const techs = await Technician.find();
  res.json(techs);
});

app.post('/api/technicians', requireAdmin, async (req, res) => {
  try {
    const tech = new Technician(req.body);
    await tech.save();
    res.status(201).json(tech);
  } catch (err) {
    res.status(400).json({ error: 'Technician already exists or invalid data' });
  }
});

app.delete('/api/technicians/:id', requireAdmin, async (req, res) => {
  await Technician.findByIdAndDelete(req.params.id);
  res.json({ success: true });
});

/* --- PAGE ROUTING --- */
app.get('/spares', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'spares.html'));
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));