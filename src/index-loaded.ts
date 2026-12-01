#!/usr/bin/env bun
import { join } from "node:path";
import { MongoClient } from "mongodb";
import { setBundledMongo } from "./builtinFns/mongo";
import { setSiteRuntime } from "./siteRuntime";

setBundledMongo({ MongoClient });
setSiteRuntime({ bundledSite: join(import.meta.dir, "node_modules/@lariocpt/crust-site") });
await import("./index");
