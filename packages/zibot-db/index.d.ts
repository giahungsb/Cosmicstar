export interface UpdateOperators<T> {
	$set?: Partial<T>;
	$inc?: Partial<Record<keyof T, number>>;
	$unset?: Partial<Record<keyof T, boolean>>;
	$push?: Partial<{ [K in keyof T]: T[K] extends any[] ? T[K][number] : never }>;
	$pull?: Partial<{ [K in keyof T]: T[K] extends any[] ? T[K][number] : never }>;
}

export type UpdateQuery<T> = Partial<T> | UpdateOperators<T>;

export interface UpdateOptions {
	upsert?: boolean;
	new?: boolean;
}

export interface UpdateResult {
	modifiedCount: number;
	matchedCount?: number;
	upsertedId?: string;
}

export interface DeleteResult {
	deletedCount: number;
}

export class Database {
	constructor(dbPath?: string);

	create<T extends { _id?: string }>(collection: string, document: T): Promise<T & { _id: string }>;

	save<T extends { _id?: string }>(collection: string, document: T): Promise<T & { _id: string }>;

	insertMany<T extends { _id?: string }>(collection: string, documents: T[]): Promise<(T & { _id: string })[]>;

	find<T>(collection: string, query?: Partial<T>): Promise<T[]>;

	findOne<T>(collection: string, query?: Partial<T>): Promise<T | null>;

	findById<T>(collection: string, id: string): Promise<T | null>;

	exists<T>(collection: string, query?: Partial<T>): Promise<boolean>;

	countDocuments<T>(collection: string, query?: Partial<T>): Promise<number>;

	updateOne<T>(collection: string, query: Partial<T>, update: UpdateQuery<T>, options?: UpdateOptions): Promise<UpdateResult>;

	findOneAndUpdate<T>(collection: string, query: Partial<T>, update: UpdateQuery<T>, options?: UpdateOptions): Promise<T | null>;

	findOneAndDelete<T>(collection: string, query: Partial<T>): Promise<T | null>;

	deleteOne<T>(collection: string, query: Partial<T>): Promise<DeleteResult>;

	deleteMany<T>(collection: string, query?: Partial<T>): Promise<DeleteResult>;
}

export interface Model<T extends { _id?: string }> {
	create(document: T): Promise<T & { _id: string }>;

	save(document: T): Promise<T & { _id: string }>;

	insertMany(documents: T[]): Promise<(T & { _id: string })[]>;

	find(query?: Partial<T>): Promise<T[]>;

	findOne(query?: Partial<T>): Promise<T | null>;

	findById(id: string): Promise<T | null>;

	exists(query?: Partial<T>): Promise<boolean>;

	countDocuments(query?: Partial<T>): Promise<number>;

	updateOne(query: Partial<T>, update: UpdateQuery<T>, options?: UpdateOptions): Promise<UpdateResult>;

	findOneAndUpdate(query: Partial<T>, update: UpdateQuery<T>, options?: UpdateOptions): Promise<T | null>;

	findOneAndDelete(query: Partial<T>): Promise<T | null>;

	deleteOne(query: Partial<T>): Promise<DeleteResult>;

	deleteMany(query?: Partial<T>): Promise<DeleteResult>;
}

export function createModel<T extends { _id?: string }>(db: Database, name: string): Model<T>;
