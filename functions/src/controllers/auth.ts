import { Request, Response } from 'express';

type SignInBody = { email: string; password: string };

export const signIn = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body as SignInBody;

    if (!email || !password) {
      return res.status(400).json({ message: 'Bad request' });
    }
    return res.status(200).json({ message: 'User signed in' });
  } catch (_err) {
    return res.status(500).json({ message: `Internal error ${_err}` });
  }
};
