import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, '..', 'data');
const STUDENTS_FILE = path.join(DATA_DIR, 'students.json');
const HISTORY_FILE = path.join(DATA_DIR, 'exam_history.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'exam_settings.json');
const ROOT_ENV_FILE = path.join(__dirname, '..', '.env');

// Load local .env file if present (zero extra dependency)
function loadLocalEnv() {
  try {
    if (!fs.existsSync(ROOT_ENV_FILE)) return;
    const lines = fs.readFileSync(ROOT_ENV_FILE, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {}
}

loadLocalEnv();

let mongoClient = null;
let db = null;
let storageStatus = {
  mode: 'json', // 'mongodb' | 'json'
  dbName: '',
  error: ''
};

export function getStorageStatus() {
  return { ...storageStatus };
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch (err) {
    console.error(`Error reading ${path.basename(filePath)}:`, err.message);
  }
  return fallback;
}

function writeJsonSafe(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error(`Error saving ${path.basename(filePath)}:`, err.message);
  }
}

/**
 * Initialize storage: connects to MongoDB Atlas if MONGODB_URI is set,
 * otherwise falls back gracefully to local JSON files.
 * Returns { studentsMap, examHistory, examSettings }.
 */
export async function initStorage(defaultSettings) {
  const uri = (process.env.MONGODB_URI || '').trim();
  const requestedDbName = (process.env.MONGODB_DB_NAME || 'gplx_songtien').trim();

  if (uri) {
    try {
      mongoClient = new MongoClient(uri, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000
      });
      await mongoClient.connect();
      db = mongoClient.db(requestedDbName);
      await db.command({ ping: 1 });

      storageStatus = {
        mode: 'mongodb',
        dbName: requestedDbName,
        error: ''
      };
      console.log(`[DB] Connected to MongoDB Atlas successfully (database: ${requestedDbName}).`);

      // Load all collections into memory
      const [studentDocs, historyDocs, settingsDoc] = await Promise.all([
        db.collection('students').find({}).toArray(),
        db.collection('exam_history').find({}).sort({ submittedAt: -1 }).toArray(),
        db.collection('settings').findOne({ _id: 'global' })
      ]);

      const studentsMap = {};
      for (const doc of studentDocs) {
        const { _id, ...rest } = doc;
        const cccd = String(rest.cccd || _id || '').trim();
        if (cccd) studentsMap[cccd] = { ...rest, cccd };
      }

      const examHistory = historyDocs.map(doc => {
        const { _id, ...rest } = doc;
        return { ...rest, id: rest.id || String(_id) };
      });

      let examSettings = { ...defaultSettings, courseModes: {} };
      if (settingsDoc) {
        const { _id, ...rest } = settingsDoc;
        examSettings = {
          ...defaultSettings,
          ...rest,
          courseModes: { ...(rest.courseModes || {}) }
        };
      }

      console.log(`[DB] Loaded ${Object.keys(studentsMap).length} students, ${examHistory.length} exam records from MongoDB Atlas.`);
      return { studentsMap, examHistory, examSettings };
    } catch (err) {
      console.error('[DB] MongoDB Atlas connection failed, falling back to local JSON:', err.message);
      storageStatus = {
        mode: 'json',
        dbName: '',
        error: `Lỗi kết nối MongoDB Atlas: ${err.message}`
      };
      db = null;
    }
  } else {
    console.log('[DB] MONGODB_URI not configured -> using local JSON storage in /data.');
    storageStatus = {
      mode: 'json',
      dbName: '',
      error: ''
    };
  }

  // Local JSON fallback
  const studentsMap = readJsonSafe(STUDENTS_FILE, {});
  const examHistory = readJsonSafe(HISTORY_FILE, []);
  const rawSettings = readJsonSafe(SETTINGS_FILE, {});
  const examSettings = {
    ...defaultSettings,
    ...rawSettings,
    courseModes: { ...(rawSettings.courseModes || {}) }
  };

  console.log(`[JSON] Loaded ${Object.keys(studentsMap).length} students, ${examHistory.length} exam records from local files.`);
  return { studentsMap, examHistory, examSettings };
}

// ================= PERSISTENCE HELPERS =================

export async function persistUpsertStudents(studentsList, fullStudentsMap) {
  if (db) {
    const ops = studentsList
      .filter(st => st && st.cccd)
      .map(st => ({
        replaceOne: {
          filter: { _id: st.cccd },
          replacement: { _id: st.cccd, ...st },
          upsert: true
        }
      }));
    if (ops.length > 0) {
      await db.collection('students').bulkWrite(ops, { ordered: false });
    }
    return;
  }
  writeJsonSafe(STUDENTS_FILE, fullStudentsMap);
}

export async function persistDeleteStudent(cccd, fullStudentsMap) {
  if (db) {
    await db.collection('students').deleteOne({ _id: cccd });
    return;
  }
  writeJsonSafe(STUDENTS_FILE, fullStudentsMap);
}

export async function persistDeleteStudentsByCourse(courseName, fullStudentsMap) {
  if (db) {
    await db.collection('students').deleteMany({ course: courseName });
    return;
  }
  writeJsonSafe(STUDENTS_FILE, fullStudentsMap);
}

export async function persistClearAllStudents() {
  if (db) {
    await db.collection('students').deleteMany({});
    return;
  }
  writeJsonSafe(STUDENTS_FILE, {});
}

export async function persistInsertExamRecord(record, fullHistory) {
  if (db) {
    await db.collection('exam_history').replaceOne(
      { _id: record.id },
      { _id: record.id, ...record },
      { upsert: true }
    );
    return;
  }
  writeJsonSafe(HISTORY_FILE, fullHistory);
}

export async function persistDeleteExamRecord(id, fullHistory) {
  if (db) {
    await db.collection('exam_history').deleteOne({ _id: id });
    return;
  }
  writeJsonSafe(HISTORY_FILE, fullHistory);
}

export async function persistClearAllExamRecords() {
  if (db) {
    await db.collection('exam_history').deleteMany({});
    return;
  }
  writeJsonSafe(HISTORY_FILE, []);
}

export async function persistSettings(settings) {
  if (db) {
    await db.collection('settings').replaceOne(
      { _id: 'global' },
      { _id: 'global', ...settings },
      { upsert: true }
    );
    return;
  }
  writeJsonSafe(SETTINGS_FILE, settings);
}
