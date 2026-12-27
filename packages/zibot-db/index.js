const { writeFile, readFile } = require("fs/promises");
const path = require("path");

class Database {
	constructor(filePath = "./database.json") {
		this.dbPath = path.resolve(filePath);
	}

	async _readData() {
		try {
			const data = await readFile(this.dbPath, "utf8");
			return JSON.parse(data);
		} catch (e) {
			if (e.code === "ENOENT") {
				await this._writeData({});
				return {};
			}
			throw e;
		}
	}

	async _writeData(data) {
		await writeFile(this.dbPath, JSON.stringify(data, null, 2));
	}

	_match(item, query = {}) {
		return Object.keys(query).every((key) => item[key] === query[key]);
	}

	_applyUpdate(doc, update = {}) {
		if (update.$set) {
			Object.assign(doc, update.$set);
		}

		if (update.$inc) {
			for (const key in update.$inc) {
				doc[key] = (doc[key] || 0) + update.$inc[key];
			}
		}

		if (update.$unset) {
			for (const key in update.$unset) {
				delete doc[key];
			}
		}

		if (update.$push) {
			for (const key in update.$push) {
				if (!Array.isArray(doc[key])) doc[key] = [];
				doc[key].push(update.$push[key]);
			}
		}

		if (update.$pull) {
			for (const key in update.$pull) {
				if (!Array.isArray(doc[key])) continue;
				doc[key] = doc[key].filter((v) => v !== update.$pull[key]);
			}
		}

		if (!update.$set && !update.$inc && !update.$unset && !update.$push && !update.$pull) {
			Object.assign(doc, update);
		}

		return doc;
	}

	async create(collection, document) {
		return this.save(collection, document);
	}

	async save(collection, document) {
		const db = await this._readData();

		if (!db[collection]) db[collection] = {};

		const id = document._id || Date.now().toString();

		db[collection][id] = {
			...document,
			_id: id,
		};

		await this._writeData(db);

		return db[collection][id];
	}

	async insertMany(collection, documents = []) {
		const results = [];

		for (const doc of documents) {
			results.push(await this.save(collection, doc));
		}

		return results;
	}

	async find(collection, query = {}) {
		const db = await this._readData();

		return Object.values(db[collection] || {}).filter((item) => this._match(item, query));
	}

	async findOne(collection, query = {}) {
		const docs = await this.find(collection, query);
		return docs[0] || null;
	}

	async findById(collection, id) {
		const db = await this._readData();
		return db[collection]?.[id] || null;
	}

	async exists(collection, query = {}) {
		return (await this.findOne(collection, query)) !== null;
	}

	async countDocuments(collection, query = {}) {
		const docs = await this.find(collection, query);
		return docs.length;
	}

	async updateOne(collection, query, update, options = {}) {
		const db = await this._readData();

		if (!db[collection]) db[collection] = {};

		const key = Object.keys(db[collection]).find((id) => this._match(db[collection][id], query));

		if (key) {
			this._applyUpdate(db[collection][key], update);

			await this._writeData(db);

			return {
				modifiedCount: 1,
				matchedCount: 1,
			};
		}

		if (options.upsert) {
			const doc = this._applyUpdate(
				{
					...query,
					_id: Date.now().toString(),
				},
				update,
			);

			db[collection][doc._id] = doc;

			await this._writeData(db);

			return {
				modifiedCount: 1,
				upsertedId: doc._id,
			};
		}

		return {
			modifiedCount: 0,
			matchedCount: 0,
		};
	}

	async findOneAndUpdate(collection, query, update, options = {}) {
		const db = await this._readData();

		if (!db[collection]) db[collection] = {};

		const key = Object.keys(db[collection]).find((id) => this._match(db[collection][id], query));

		if (!key) {
			if (!options.upsert) return null;

			const doc = this._applyUpdate(
				{
					...query,
					_id: Date.now().toString(),
				},
				update,
			);

			db[collection][doc._id] = doc;

			await this._writeData(db);

			return doc;
		}

		const oldDoc = structuredClone(db[collection][key]);

		this._applyUpdate(db[collection][key], update);

		await this._writeData(db);

		return options.new ? db[collection][key] : oldDoc;
	}

	async findOneAndDelete(collection, query) {
		const db = await this._readData();

		const key = Object.keys(db[collection] || {}).find((id) => this._match(db[collection][id], query));

		if (!key) return null;

		const deleted = db[collection][key];

		delete db[collection][key];

		await this._writeData(db);

		return deleted;
	}

	async deleteOne(collection, query) {
		const deleted = await this.findOneAndDelete(collection, query);

		return {
			deletedCount: deleted ? 1 : 0,
		};
	}

	async deleteMany(collection, query = {}) {
		const db = await this._readData();

		let deletedCount = 0;

		for (const key of Object.keys(db[collection] || {})) {
			if (this._match(db[collection][key], query)) {
				delete db[collection][key];
				deletedCount++;
			}
		}

		await this._writeData(db);

		return { deletedCount };
	}
}

function createModel(db, name) {
	return {
		create: (doc) => db.create(name, doc),
		save: (doc) => db.save(name, doc),

		find: (query) => db.find(name, query),
		findOne: (query) => db.findOne(name, query),
		findById: (id) => db.findById(name, id),

		exists: (query) => db.exists(name, query),
		countDocuments: (query) => db.countDocuments(name, query),

		insertMany: (docs) => db.insertMany(name, docs),

		updateOne: (query, update, options) => db.updateOne(name, query, update, options),

		findOneAndUpdate: (query, update, options) => db.findOneAndUpdate(name, query, update, options),

		findOneAndDelete: (query) => db.findOneAndDelete(name, query),

		deleteOne: (query) => db.deleteOne(name, query),

		deleteMany: (query) => db.deleteMany(name, query),
	};
}

module.exports = {
	Database,
	createModel,
};
