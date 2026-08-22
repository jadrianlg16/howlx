
const ErrorMessage = ({ message }: { message: string }) => {
    return (
        // `border-red-500` on its own draws nothing without a width utility, so
        // the box never had the border it was styled for.
        <p
            data-testid="error-message"
            role="alert"
            className="w-full mb-6 rounded-md border border-red-500 bg-red-100 px-3 py-2 text-sm text-red-700"
        >
            {message}
        </p>
    )
}

export default ErrorMessage;
