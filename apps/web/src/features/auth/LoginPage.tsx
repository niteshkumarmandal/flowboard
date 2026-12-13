import { zodResolver } from "@hookform/resolvers/zod";
import { LoginSchema, type LoginInput } from "@flowboard/shared";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { applyApiErrorToForm } from "@/lib/formErrors";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { useAuth } from "./AuthProvider";

export function LoginPage() {
    const { login } = useAuth();

    const {
        register, // connects an <input> to the form
        handleSubmit,
        setError,
        formState: { errors, isSubmitting },
    } = useForm<LoginInput>({
        resolver: zodResolver(LoginSchema), // validate with the SHARED schema
        defaultValues: { email: "", password: "" },
    });

    const onSubmit = handleSubmit(async (values) => {
        try {
            await login(values);
            // Success: AuthProvider flips status, PublicOnlyRoute redirects us. Nothing else to do.
        } catch (error) {
            applyApiErrorToForm(error, setError); // "Invalid email or password" etc.
        }
    });

    return (
        <div className="mx-auto mt-16 w-full max-w-sm px-4">
            <h1 className="mb-6 text-2xl font-semibold">Sign in to Flowboard</h1>

            <form onSubmit={onSubmit} noValidate className="space-y-4">
                <Input
                    label="Email"
                    type="email"
                    autoComplete="email"
                    error={errors.email?.message}
                    {...register("email")}
                />
                <Input
                    label="Password"
                    type="password"
                    autoComplete="current-password"
                    error={errors.password?.message}
                    {...register("password")}
                />

                {errors.root?.server && (
                    <p role="alert" className="text-sm text-red-600">
                        {errors.root.server.message}
                    </p>
                )}

                <Button type="submit" className="w-full" loading={isSubmitting}>
                    Sign in
                </Button>
            </form>

            <p className="mt-4 text-center text-sm text-slate-600">
                New here?{" "}
                <Link to="/signup" className="text-indigo-600 hover:underline">
                    Create an account
                </Link>
            </p>
        </div>
    );
}
