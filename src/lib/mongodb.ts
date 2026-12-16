import "server-only";

import mongoose from "mongoose";

interface MongooseCache {
  connection: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  var __mongooseCache: MongooseCache | undefined;
}

const cached = (globalThis.__mongooseCache ??= {
  connection: null,
  promise: null,
});

export async function connectToDatabase(): Promise<typeof mongoose> {
  if (cached.connection) {
    return cached.connection;
  }

  if (!cached.promise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      throw new Error(
        "MONGODB_URI is not set. Add it to the project root .env.local file.",
      );
    }

    cached.promise = mongoose.connect(uri).catch(() => {
      cached.promise = null;
      throw new Error(
        "Unable to connect to MongoDB. Check MONGODB_URI and your Atlas network access settings.",
      );
    });
  }

  cached.connection = await cached.promise;
  return cached.connection;
}
