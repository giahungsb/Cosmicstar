const fs = require("fs");
const { writeFile, readFile, rename, mkdir } = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

// Cosmicstar v3.4.1: LocalDB là fallback cuối khi Mongo/SQLite lỗi, nhưng
// trước đây _match chỉ so sánh === nên mọi filter có toán tử kiểu
// { coin: { $gte: 200 } } đều trượt. Hệ quả thật: người chơi có 760 Star
// vẫn bị /hunt báo "Không đủ Star" vì findOne đọc được 760 còn
// findOneAndUpdate có điều kiện không khớp bản ghi nào. Lớp này nay dùng
// cùng ngữ nghĩa filter/update với startup/prismaDB.js: toán tử so sánh,
// $or/$and/$elemMatch, đường dẫn lồng nhau, $addToSet/$setOnInsert và khóa
// ghi trong một tiến trình để điều kiện nguyên tử có ý nghĩa.

const isPlainObject = (value) =>
	value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
const isContainer = (value) => value !== null && typeof value === "object" && !(value instanceof Date);
const isArrayIndex = (part) => /^\d+$/.test(part);
const hasOperator = (value) => isPlainObject(value) && Object.keys(value).some((key) => key.startsWith("$"));
const clone = (value) => (value === undefined ? undefined : structuredClone(value));

const deepEqual = (a, b) => {
	if (a instanceof Date || b instanceof Date) {
		const left = a instanceof Date ? a.getTime() : typeof a === "string" ? new Date(a).getTime() : NaN;
		const right = b instanceof Date ? b.getTime() : typeof b === "string" ? new Date(b).getTime() : NaN;
		return Number.isFinite(left) && left === right;
	}
	// Không ép chuỗi số qua Number: Discord ID dài hơn 2^53, ép kiểu
	// làm hai ID khác nhau va chạm thành một và đọc nhầm hồ sơ người
	// khác. So sánh operator ($gte...) vẫn ép kiểu ở toComparable.
	return JSON.stringify(a) === JSON.stringify(b);
};

// Ngày trong JSON là chuỗi ISO, filter có thể là Date; số cũ có thể lưu
// dạng chuỗi. Ép về cùng kiểu trước khi so sánh để $gte/$lte không trượt oan.
const toComparable = (value) => {
	if (value instanceof Date) return value.getTime();
	if (typeof value === "string") {
		if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
			const time = new Date(value).getTime();
			if (!Number.isNaN(time)) return time;
		}
		if (value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
	}
	return value;
};

const getPathParts = (current, parts) => {
	if (parts.length === 0) return current;
	if (current == null) return undefined;
	const [part, ...rest] = parts;
	if (Array.isArray(current)) {
		if (isArrayIndex(part)) return getPathParts(current[Number(part)], rest);
		const values = current.map((item) => getPathParts(item, parts)).filter((value) => value !== undefined);
		return values.length ? values : undefined;
	}
	return getPathParts(current[part], rest);
};
const getPath = (object, dottedPath) => getPathParts(object, String(dottedPath).split("."));

const keyFor = (container, part) => (Array.isArray(container) && isArrayIndex(part) ? Number(part) : part);
const resolvePositionalParts = (parts, positionalIndexes = {}) => {
	const resolved = [];
	for (const part of parts) {
		if (part === "$") {
			const arrayField = resolved[resolved.length - 1];
			const index = positionalIndexes[arrayField];
			resolved.push(index === undefined ? part : String(index));
		} else {
			resolved.push(part);
		}
	}
	return resolved;
};
const setPath = (object, dottedPath, value, positionalIndexes = {}) => {
	const parts = resolvePositionalParts(String(dottedPath).split("."), positionalIndexes);
	let current = object;
	for (let i = 0; i < parts.length - 1; i++) {
		const key = keyFor(current, parts[i]);
		if (!isContainer(current[key])) current[key] = isArrayIndex(parts[i + 1]) ? [] : {};
		current = current[key];
	}
	current[keyFor(current, parts[parts.length - 1])] = clone(value);
};
const unsetPath = (object, dottedPath, positionalIndexes = {}) => {
	const parts = resolvePositionalParts(String(dottedPath).split("."), positionalIndexes);
	let current = object;
	for (let i = 0; i < parts.length - 1; i++) {
		current = current?.[keyFor(current, parts[i])];
		if (current == null) return;
	}
	delete current[keyFor(current, parts[parts.length - 1])];
};

const matchesOperator = (actual, operator, expected) => {
	if (Array.isArray(actual) && operator !== "$ne" && operator !== "$nin") {
		return actual.some((item) => matchesOperator(item, operator, expected));
	}
	const left = toComparable(actual);
	const right = toComparable(expected);
	switch (operator) {
		case "$gte":
			return left >= right;
		case "$gt":
			return left > right;
		case "$lte":
			return left <= right;
		case "$lt":
			return left < right;
		case "$ne":
			return Array.isArray(actual) ? !actual.some((item) => deepEqual(item, expected)) : !deepEqual(actual, expected);
		case "$in":
			if (!Array.isArray(expected)) return false;
			return Array.isArray(actual)
				? actual.some((item) => expected.some((candidate) => deepEqual(candidate, item)))
				: expected.some((candidate) => deepEqual(candidate, actual));
		case "$nin":
			if (!Array.isArray(expected)) return false;
			return Array.isArray(actual)
				? !actual.some((item) => expected.some((candidate) => deepEqual(candidate, item)))
				: !expected.some((candidate) => deepEqual(candidate, actual));
		case "$exists":
			return expected ? actual !== undefined : actual === undefined;
		case "$regex": {
			const text = String(actual || "");
			if (expected instanceof RegExp) return expected.test(text);
			try {
				return new RegExp(expected, "i").test(text);
			} catch {
				return text.includes(String(expected));
			}
		}
		default:
			return false;
	}
};

const normalizeIdFilter = (filter = {}) => {
	const normalized = { ...filter };
	if (normalized._id !== undefined && normalized.id === undefined && normalized.userID === undefined) {
		// LocalDB lưu khóa chính ở _id; giữ nguyên _id để khớp trực tiếp.
		return normalized;
	}
	return normalized;
};

const matchesFilter = (document, rawFilter = {}) => {
	const filter = normalizeIdFilter(rawFilter || {});
	for (const [fieldPath, expected] of Object.entries(filter)) {
		if (fieldPath === "$and" && Array.isArray(expected)) {
			if (!expected.every((entry) => matchesFilter(document, entry))) return false;
			continue;
		}
		if (fieldPath === "$or" && Array.isArray(expected)) {
			if (!expected.some((entry) => matchesFilter(document, entry))) return false;
			continue;
		}
		if (fieldPath === "$nor" && Array.isArray(expected)) {
			if (expected.some((entry) => matchesFilter(document, entry))) return false;
			continue;
		}
		const actual = getPath(document, fieldPath);
		if (isPlainObject(expected) && isPlainObject(expected.$elemMatch)) {
			if (!Array.isArray(actual) || !actual.some((item) => matchesFilter(item, expected.$elemMatch))) return false;
			continue;
		}
		if (hasOperator(expected)) {
			for (const [operator, operatorValue] of Object.entries(expected)) {
				if (!matchesOperator(actual, operator, operatorValue)) return false;
			}
			continue;
		}
		if (Array.isArray(actual)) {
			if (!actual.some((item) => deepEqual(item, expected))) return false;
			continue;
		}
		// { field: null } khớp cả null lẫn thiếu field, như Mongo/Prisma shim.
		if (expected === null && actual === undefined) continue;
		if (!deepEqual(actual, expected)) return false;
	}
	return true;
};

const findPositionalIndexes = (document, filter = {}) => {
	const grouped = {};
	const indexes = {};
	for (const [fieldPath, expected] of Object.entries(filter || {})) {
		if (fieldPath.startsWith("$")) continue;
		if (isPlainObject(expected) && isPlainObject(expected.$elemMatch)) {
			const array = document?.[fieldPath];
			if (Array.isArray(array)) {
				const index = array.findIndex((item) => matchesFilter(item, expected.$elemMatch));
				if (index !== -1) indexes[fieldPath] = index;
			}
			continue;
		}
		if (!fieldPath.includes(".")) continue;
		const [arrayField, ...rest] = fieldPath.split(".");
		if (!Array.isArray(document?.[arrayField]) || rest.length === 0) continue;
		grouped[arrayField] = grouped[arrayField] || {};
		grouped[arrayField][rest.join(".")] = expected;
	}
	for (const [arrayField, elementFilter] of Object.entries(grouped)) {
		const index = document[arrayField].findIndex((item) => matchesFilter(item, elementFilter));
		if (index !== -1) indexes[arrayField] = index;
	}
	return indexes;
};

const extractEqualityFields = (filter = {}) => {
	const result = {};
	for (const [fieldPath, value] of Object.entries(filter || {})) {
		if (fieldPath.includes(".") || fieldPath.startsWith("$") || hasOperator(value) || isPlainObject(value)) continue;
		result[fieldPath] = value;
	}
	return result;
};

class Database {
	constructor(filePath = "./database.json") {
		this.dbPath = path.resolve(filePath);
		this._queue = Promise.resolve();
	}

	// Xếp hàng mọi thao tác: read-modify-write của hai command song song
	// không ghi đè nhau, điều kiện $gte/$ne mới thật sự nguyên tử.
	_withLock(task) {
		const run = this._queue.then(task, task);
		this._queue = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	async _readData() {
		try {
			const data = await readFile(this.dbPath, "utf8");
			const parsed = JSON.parse(data || "{}");
			return isPlainObject(parsed) ? parsed : {};
		} catch (e) {
			if (e.code === "ENOENT") return {};
			throw e;
		}
	}

	async _writeData(data) {
		await mkdir(path.dirname(this.dbPath), { recursive: true });
		const tmpPath = `${this.dbPath}.tmp-${process.pid}-${crypto.randomUUID()}`;
		await writeFile(tmpPath, JSON.stringify(data, null, 2));
		await rename(tmpPath, this.dbPath);
	}

	_match(item, query = {}) {
		return matchesFilter(item, query);
	}

	_applyUpdate(doc, update = {}, options = {}) {
		const positionalIndexes = findPositionalIndexes(doc, options.filter);
		const entries = Object.entries(update || {});
		const plainEntries = entries.filter(([key]) => !key.startsWith("$"));
		const operatorEntries = entries.filter(([key]) => key.startsWith("$"));

		for (const [fieldPath, value] of plainEntries) setPath(doc, fieldPath, value, positionalIndexes);

		for (const [operator, values] of operatorEntries) {
			if (operator === "$upsert") continue;
			if (operator === "$setOnInsert" && !options.isInsert) continue;
			if (!isPlainObject(values)) continue;
			for (const [fieldPath, value] of Object.entries(values)) {
				switch (operator) {
					case "$set":
					case "$setOnInsert":
						setPath(doc, fieldPath, value, positionalIndexes);
						break;
					case "$inc": {
						const parts = resolvePositionalParts(fieldPath.split("."), positionalIndexes);
						const current = Number(toComparable(getPathParts(doc, parts)) || 0);
						setPath(doc, fieldPath, current + Number(value || 0), positionalIndexes);
						break;
					}
					case "$unset":
						unsetPath(doc, fieldPath, positionalIndexes);
						break;
					case "$addToSet": {
						const current = getPath(doc, fieldPath);
						const array = Array.isArray(current) ? [...current] : [];
						const items = isPlainObject(value) && Array.isArray(value.$each) ? value.$each : [value];
						for (const item of items) {
							if (!array.some((existing) => deepEqual(existing, item))) array.push(clone(item));
						}
						setPath(doc, fieldPath, array, positionalIndexes);
						break;
					}
					case "$push": {
						const current = getPath(doc, fieldPath);
						const array = Array.isArray(current) ? [...current] : [];
						const items = isPlainObject(value) && Array.isArray(value.$each) ? value.$each : [value];
						for (const item of items) array.push(clone(item));
						setPath(doc, fieldPath, array, positionalIndexes);
						break;
					}
					case "$pull": {
						const current = getPath(doc, fieldPath);
						if (!Array.isArray(current)) break;
						const kept = current.filter((item) =>
							isPlainObject(value) && !hasOperator(value)
								? !matchesFilter(item, value)
								: !deepEqual(item, value),
						);
						setPath(doc, fieldPath, kept, positionalIndexes);
						break;
					}
					default:
						break;
				}
			}
		}
		return doc;
	}

	_newId() {
		return crypto.randomUUID();
	}

	async create(collection, document, options = {}) {
		return this.save(collection, document, options);
	}

	async save(collection, document, options = {}) {
		return this._withLock(async () => {
			const db = await this._readData();
			if (!db[collection] || !isPlainObject(db[collection])) db[collection] = {};
			const plain = { ...(document || {}) };
			delete plain.save;
			let id = String(plain._id || plain.id || this._newId());
			// Chống row trùng theo identity (vd ZiUser.userID): save một
			// document chưa có id nhưng userID đã tồn tại thì ghi vào bản
			// ghi cũ thay vì tạo bản sao khiến findOne đọc lúc này lúc kia.
			const identityFields = Array.isArray(options.identityFields) ? options.identityFields : [];
			if (identityFields.length && identityFields.every((field) => plain[field] !== undefined && plain[field] !== null)) {
				const existingKey = Object.keys(db[collection]).find((key) =>
					identityFields.every((field) => String(db[collection][key]?.[field] ?? "") === String(plain[field])),
				);
				if (existingKey) id = existingKey;
			}
			const stored = { ...clone(plain), _id: id, id: plain.id || id };
			if (db[collection][id]?.id) stored.id = db[collection][id].id;
			db[collection][id] = stored;
			await this._writeData(db);
			return clone(stored);
		});
	}

	async insertMany(collection, documents = [], options = {}) {
		const results = [];
		for (const doc of documents) results.push(await this.save(collection, doc, options));
		return results;
	}

	async find(collection, query = {}, projection) {
		return this._withLock(async () => {
			const db = await this._readData();
			const docs = Object.values(db[collection] || {})
				.filter((item) => this._match(item, query))
				.map((item) => clone(item));
			if (!projection || !Object.keys(projection).length) return docs;
			const include = Object.entries(projection)
				.filter(([, enabled]) => enabled)
				.map(([field]) => field);
			if (!include.length) return docs;
			return docs.map((doc) => {
				const projected = {};
				for (const field of include) if (doc[field] !== undefined) projected[field] = doc[field];
				if (doc._id !== undefined) projected._id = doc._id;
				if (doc.id !== undefined) projected.id = doc.id;
				return projected;
			});
		});
	}

	async findOne(collection, query = {}, projection) {
		const docs = await this.find(collection, query, projection);
		return docs[0] || null;
	}

	async findById(collection, id) {
		return this._withLock(async () => {
			const db = await this._readData();
			const direct = db[collection]?.[id];
			if (direct) return clone(direct);
			const found = Object.values(db[collection] || {}).find((item) => item.id === id || item._id === id);
			return found ? clone(found) : null;
		});
	}

	async exists(collection, query = {}) {
		return (await this.findOne(collection, query)) !== null;
	}

	async countDocuments(collection, query = {}) {
		return (await this.find(collection, query)).length;
	}

	async updateOne(collection, query, update, options = {}) {
		return this._withLock(async () => {
			const db = await this._readData();
			if (!db[collection] || !isPlainObject(db[collection])) db[collection] = {};
			const key = Object.keys(db[collection]).find((id) => this._match(db[collection][id], query));
			if (key) {
				this._applyUpdate(db[collection][key], update, { filter: query, isInsert: false });
				await this._writeData(db);
				return { acknowledged: true, modifiedCount: 1, matchedCount: 1, upsertedCount: 0, upsertedId: null };
			}
			if (options.upsert || update?.$upsert) {
				const doc = this._applyUpdate(extractEqualityFields(query), update, { filter: query, isInsert: true });
				const id = String(doc._id || doc.id || this._newId());
				doc._id = id;
				doc.id = doc.id || id;
				db[collection][id] = doc;
				await this._writeData(db);
				return { acknowledged: true, modifiedCount: 0, matchedCount: 0, upsertedCount: 1, upsertedId: id };
			}
			return { acknowledged: true, modifiedCount: 0, matchedCount: 0, upsertedCount: 0, upsertedId: null };
		});
	}

	async findOneAndUpdate(collection, query, update, options = {}) {
		return this._withLock(async () => {
			const db = await this._readData();
			if (!db[collection] || !isPlainObject(db[collection])) db[collection] = {};
			const key = Object.keys(db[collection]).find((id) => this._match(db[collection][id], query));
			if (!key) {
				if (!options.upsert && !update?.$upsert) return null;
				const doc = this._applyUpdate(extractEqualityFields(query), update, { filter: query, isInsert: true });
				const id = String(doc._id || doc.id || this._newId());
				doc._id = id;
				doc.id = doc.id || id;
				db[collection][id] = doc;
				await this._writeData(db);
				return clone(doc);
			}
			const oldDoc = clone(db[collection][key]);
			this._applyUpdate(db[collection][key], update, { filter: query, isInsert: false });
			await this._writeData(db);
			return clone(options.new ? db[collection][key] : oldDoc);
		});
	}

	async findOneAndDelete(collection, query) {
		return this._withLock(async () => {
			const db = await this._readData();
			const key = Object.keys(db[collection] || {}).find((id) => this._match(db[collection][id], query));
			if (!key) return null;
			const deleted = clone(db[collection][key]);
			delete db[collection][key];
			await this._writeData(db);
			return deleted;
		});
	}

	async deleteOne(collection, query) {
		const deleted = await this.findOneAndDelete(collection, query);
		return { acknowledged: true, deletedCount: deleted ? 1 : 0 };
	}

	async deleteMany(collection, query = {}) {
		return this._withLock(async () => {
			const db = await this._readData();
			let deletedCount = 0;
			for (const key of Object.keys(db[collection] || {})) {
				if (this._match(db[collection][key], query)) {
					delete db[collection][key];
					deletedCount++;
				}
			}
			await this._writeData(db);
			return { acknowledged: true, deletedCount };
		});
	}
}

const makeQuery = (executor) => {
	let promise;
	const getPromise = () => {
		if (!promise) promise = Promise.resolve().then(executor);
		return promise;
	};
	return {
		then: (...args) => getPromise().then(...args),
		catch: (...args) => getPromise().catch(...args),
		finally: (...args) => getPromise().finally(...args),
		lean: () => getPromise().then((result) => clone(result)),
	};
};

function createModel(db, name, options = {}) {
	const defaults = options.defaults || {};
	const identityFields = Array.isArray(options.identityFields) ? options.identityFields : [];
	const jsonFields = new Set(options.jsonFields || []);
	const dateFields = new Set(options.dateFields || []);

	const addDefaults = (doc) => {
		if (!doc || typeof doc !== "object") return doc;
		const result = { ...doc };
		for (const [field, value] of Object.entries(defaults)) {
			if (jsonFields.has(field)) {
				if (result[field] === undefined) result[field] = clone(value);
			} else if (result[field] == null) {
				result[field] = clone(value);
			}
		}
		for (const field of dateFields) {
			if (result[field] && !(result[field] instanceof Date)) {
				const date = new Date(result[field]);
				if (!Number.isNaN(date.getTime())) result[field] = date;
			}
		}
		return result;
	};

	const decorate = (doc, withDefaults = true) => {
		if (!doc || typeof doc !== "object") return doc;
		const result = withDefaults ? addDefaults(clone(doc)) : clone(doc);
		Object.defineProperty(result, "save", {
			enumerable: false,
			configurable: true,
			writable: true,
			value: async () => {
				const plain = { ...result };
				delete plain.save;
				const saved = await db.save(name, plain, { identityFields });
				Object.assign(result, addDefaults(clone(saved)));
				return result;
			},
		});
		return result;
	};
	const decorateMany = (docs, withDefaults = true) =>
		Array.isArray(docs) ? docs.map((doc) => decorate(doc, withDefaults)) : decorate(docs, withDefaults);

	return {
		create: async (doc) => decorate(await db.create(name, addDefaults(doc), { identityFields })),
		save: async (doc) => decorate(await db.save(name, addDefaults(doc), { identityFields })),
		find: (query, projection) =>
			makeQuery(async () => decorateMany(await db.find(name, query, projection), !projection)),
		findOne: (query, projection) =>
			makeQuery(async () => decorate(await db.findOne(name, query, projection), !projection)),
		findById: (id) => makeQuery(async () => decorate(await db.findById(name, id))),
		exists: (query) => db.exists(name, query),
		countDocuments: (query) => db.countDocuments(name, query),
		insertMany: async (docs) => decorateMany(await db.insertMany(name, (docs || []).map(addDefaults), { identityFields })),
		updateOne: (query, update, updateOptions) => db.updateOne(name, query, update, updateOptions),
		findOneAndUpdate: async (query, update, updateOptions) =>
			decorate(await db.findOneAndUpdate(name, query, update, updateOptions)),
		findOneAndDelete: async (query) => decorate(await db.findOneAndDelete(name, query)),
		deleteOne: (query) => db.deleteOne(name, query),
		deleteMany: (query) => db.deleteMany(name, query),
	};
}

module.exports = {
	Database,
	createModel,
	_internals: { matchesFilter, matchesOperator, getPath, setPath },
};
