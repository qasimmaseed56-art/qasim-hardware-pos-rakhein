import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import LoginForm from "./LoginForm";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-sm">
        <h1 className="text-xl font-bold">Qasim Hardware & Sanitary Store</h1>
        <p className="text-gray-500 mb-5">Login karein</p>
        <LoginForm />
      </div>
    </div>
  );
}
