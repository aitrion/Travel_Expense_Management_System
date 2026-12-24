import "server-only";

import bcrypt from "bcryptjs";
import NextAuth, { type NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import UserModel from "@/models/User";
import { connectToDatabase } from "@/lib/mongodb";
import { isAuthSessionVersionCurrent } from "@/lib/auth-session-version";

export const authOptions: NextAuthOptions = {
  get secret() {
    const secret = process.env.NEXTAUTH_SECRET?.trim();
    if (!secret) {
      throw new Error(
        "NEXTAUTH_SECRET is required. Set it in the server environment before using authentication.",
      );
    }

    return secret;
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,
  },
  useSecureCookies: process.env.NODE_ENV === "production",
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        email: { label: "Email address", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email?.trim().toLowerCase();
        const password = credentials?.password;

        if (
          !email ||
          email.length > 254 ||
          !password ||
          Buffer.byteLength(password, "utf8") > 72
        ) {
          return null;
        }

        await connectToDatabase();
        const user = await UserModel.findOne({ email })
          .select("name email passwordHash isEmailVerified")
          .exec();

        if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
          return null;
        }

        if (!user.isEmailVerified) {
          return null;
        }

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      const userId = user?.id ?? token.sub;
      if (!userId) {
        return token;
      }

      await connectToDatabase();
      const currentUser = await UserModel.findById(userId)
        .select("sessionVersion")
        .lean()
        .exec();
      if (!currentUser) {
        throw new Error("The user session is no longer valid.");
      }

      const currentVersion = currentUser.sessionVersion ?? 0;
      if (
        !user &&
        !isAuthSessionVersionCurrent(token.sessionVersion, currentVersion)
      ) {
        throw new Error("The user session has been revoked.");
      }

      token.sessionVersion = currentVersion;
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
      }

      return session;
    },
  },
};

export const authHandler = NextAuth(authOptions);
