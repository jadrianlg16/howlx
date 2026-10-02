import Link from "next/link";

interface Props {
  /**
   * Why access was refused. The default assumes the visitor is signed out,
   * which is wrong for a page that is gated on a ROLE — telling a signed-in
   * consultant to "haz login" sends them to a form they have already filled
   * in. Role-gated pages pass their own message and hide the sign-in link.
   */
  message?: string;
  /** Show the "Iniciar Sesión" link. Off for a caller who is already signed in. */
  showLogin?: boolean;
}

const RestrictedAccess = ({
  message = "Haz login para acceder a esta página.",
  showLogin = true,
}: Props) => {
  return (
    <div className="flex h-screen flex-col items-center justify-center bg-bg-dark">
      <h1 className="mb-4 text-2xl font-bold">Acceso Denegado</h1>
      <p className="max-w-md px-6 text-center text-lg">{message}</p>
      {showLogin && (
        <Link
          href="/auth?mode=login"
          className="mt-4 rounded bg-primary px-4 py-2 text-white"
        >
          Iniciar Sesión
        </Link>
      )}
    </div>
  );
};

export default RestrictedAccess;
