// apps/web/src/features/auth/SignupPage.tsx
import { zodResolver } from "@hookform/resolvers/zod";
import { SignupSchema, type SignupInput } from "@flowboard/shared";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { applyApiErrorToForm } from "@/lib/formErrors";
import { isApiError } from "@/lib/http";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { useAuth } from "./AuthProvider";

export function SignupPage() {
    const { signup } = useAuth();

    const {
        register,
        handleSubmit,
        setError,
        formState: { errors, isSubmitting },
    } = useForm<SignupInput>({
        resolver: zodResolver(SignupSchema),
        defaultValues: { name: "", email: "", password: "" },
    });

    const onSubmit = handleSubmit(async (values) => {
        try {
            await signup(values);
        } catch (error) {
            // A specific server rule gets a specific place on the form.
            if (isApiError(error) && error.code === "EMAIL_TAKEN") {
                setError("email", {
                    message: "That email already has an account. Try signing in.",
                });
                return;
            }
            applyApiErrorToForm(error, setError);
        }
    });

    return (
        <div className="mx-auto mt-16 w-full max-w-sm px-4">
            <h1 className="mb-6 text-2xl font-semibold">Create your account</h1>

            <form onSubmit={onSubmit} noValidate className="space-y-4">
                <Input
                    label="Name"
                    autoComplete="name"
                    error={errors.name?.message}
                    {...register("name")}
                />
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
                    autoComplete="new-password"
                    error={errors.password?.message}
                    {...register("password")}
                />

                {errors.root?.server && (
                    <p role="alert" className="text-sm text-red-600">
                        {errors.root.server.message}
                    </p>
                )}

                <Button type="submit" className="w-full" loading={isSubmitting}>
                    Create account
                </Button>
            </form>

            <p className="mt-4 text-center text-sm text-slate-600">
                Already have an account?{" "}
                <Link to="/login" className="text-indigo-600 hover:underline">
                    Sign in
                </Link>
            </p>
        </div>
    );
}
