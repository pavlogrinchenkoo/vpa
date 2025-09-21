import express from "express";
import cors from "cors";
import authRoutes from "./routes/authRoutes";

const app = express();

app.use(cors({ origin: true }));
app.use(express.json());

app.use("/events", authRoutes);

export const api = app;
