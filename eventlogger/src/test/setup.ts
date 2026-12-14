import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

// this is a global function that is called before all tests are run
// it will create a new mongo memory server and connect mongoose to it
// this is to ensure that the test suite is connected to the same database
// as the express app

let mongo: any;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  const mongoUri = mongo.getUri();

  await mongoose.connect(mongoUri, {});
});

// this is a global function that is called before each test
// it will clear all mocks and delete all collections in the database
// this is to ensure that each test is run in isolation
beforeEach(async () => {
  jest.clearAllMocks();
  const collections = await mongoose.connection.db.collections();
  for (let collection of collections) {
    await collection.deleteMany({});
  }
});

// this is a global function that is called after all tests are run
// it will stop the mongo memory server and close the mongoose connection
// this is to ensure that the test suite exits properly
afterAll(async () => {
  if (mongo) {
    await mongo.stop();
  }
  await mongoose.connection.close();
});
