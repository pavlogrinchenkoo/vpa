import express from "express";
import { signIn } from "../controllers/auth";

const router = express.Router();

router.get("/", signIn);

export default router;
