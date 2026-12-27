# @zibot/db

Một thư viện database JSON lightweight với API mô phỏng MongoDB/Mongoose để dễ dàng fallback hoặc migrate project mà không cần cài
MongoDB.

## Tính năng

- Không cần database server
- Lưu dữ liệu trực tiếp vào file JSON
- API gần giống MongoDB/Mongoose
- Hỗ trợ TypeScript
- Hỗ trợ update operators:
  - `$set`
  - `$inc`
  - `$unset`
  - `$push`
  - `$pull`
- Hỗ trợ:
  - `find`
  - `findOne`
  - `findById`
  - `create`
  - `save`
  - `insertMany`
  - `updateOne`
  - `findOneAndUpdate`
  - `findOneAndDelete`
  - `deleteOne`
  - `deleteMany`
  - `exists`
  - `countDocuments`
- Hỗ trợ `upsert`
- Hỗ trợ `new: true`

---

# Cài đặt

```bash
npm install @zibot/db
```

---

# Khởi tạo

```js
const { Database, createModel } = require("@zibot/db");

const db = new Database("./database.json");

const users = createModel(db, "users");
```

---

# Ví dụ sử dụng

## create / save

```js
await users.create({
	name: "Alice",
	age: 20,
});

await users.save({
	name: "Bob",
});
```

---

## find

```js
const results = await users.find({
	age: 20,
});

console.log(results);
```

---

## findOne

```js
const user = await users.findOne({
	name: "Alice",
});

console.log(user);
```

---

## findById

```js
const user = await users.findById("1746867000");

console.log(user);
```

---

## updateOne

```js
await users.updateOne(
	{ name: "Alice" },
	{
		$set: {
			age: 25,
		},
	},
);
```

---

## findOneAndUpdate

```js
const updated = await users.findOneAndUpdate(
	{ name: "Alice" },
	{
		$inc: {
			coins: 100,
		},
	},
	{
		new: true,
	},
);

console.log(updated);
```

---

## upsert

```js
await users.updateOne(
	{
		name: "Unknown",
	},
	{
		$set: {
			age: 18,
		},
	},
	{
		upsert: true,
	},
);
```

---

## deleteOne

```js
await users.deleteOne({
	name: "Alice",
});
```

---

## deleteMany

```js
await users.deleteMany({
	banned: true,
});
```

---

## findOneAndDelete

```js
const deleted = await users.findOneAndDelete({
	name: "Bob",
});

console.log(deleted);
```

---

## insertMany

```js
await users.insertMany([
	{
		name: "A",
	},
	{
		name: "B",
	},
]);
```

---

## exists

```js
const exists = await users.exists({
	name: "Alice",
});

console.log(exists);
```

---

## countDocuments

```js
const total = await users.countDocuments({
	verified: true,
});

console.log(total);
```

---

# Update Operators

## `$set`

```js
await users.updateOne(
	{ name: "Alice" },
	{
		$set: {
			age: 30,
		},
	},
);
```

---

## `$inc`

```js
await users.updateOne(
	{ name: "Alice" },
	{
		$inc: {
			coins: 50,
		},
	},
);
```

---

## `$unset`

```js
await users.updateOne(
	{ name: "Alice" },
	{
		$unset: {
			tempField: true,
		},
	},
);
```

---

## `$push`

```js
await users.updateOne(
	{ name: "Alice" },
	{
		$push: {
			tags: "admin",
		},
	},
);
```

---

## `$pull`

```js
await users.updateOne(
	{ name: "Alice" },
	{
		$pull: {
			tags: "admin",
		},
	},
);
```

---

# TypeScript

```ts
import { Database, createModel } from "@zibot/db";

interface User {
	_id?: string;
	name: string;
	age: number;
	coins: number;
	tags: string[];
}

const db = new Database("./database.json");

const users = createModel<User>(db, "users");

await users.updateOne(
	{ name: "Alice" },
	{
		$inc: {
			coins: 100,
		},
	},
);
```

---

# API

## Database

### Constructor

```ts
new Database(path?: string)
```

---

## Methods

| Method               | Description            |
| -------------------- | ---------------------- |
| `create()`           | Tạo document           |
| `save()`             | Lưu document           |
| `insertMany()`       | Thêm nhiều document    |
| `find()`             | Tìm nhiều document     |
| `findOne()`          | Tìm một document       |
| `findById()`         | Tìm theo `_id`         |
| `updateOne()`        | Update document        |
| `findOneAndUpdate()` | Update và trả document |
| `findOneAndDelete()` | Xóa và trả document    |
| `deleteOne()`        | Xóa một document       |
| `deleteMany()`       | Xóa nhiều document     |
| `exists()`           | Kiểm tra tồn tại       |
| `countDocuments()`   | Đếm document           |

---

# Mục tiêu thư viện

`@zibot/db` được thiết kế cho:

- Discord bots
- Local projects
- Lightweight apps
- Fallback database
- Development/testing
- Offline storage
- Small APIs

Không phù hợp cho:

- Dữ liệu cực lớn
- Concurrent write cực cao
- Multi-server production

---

# License

MIT
