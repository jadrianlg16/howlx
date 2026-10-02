import { RingLoader } from "react-spinners";

const Spinner = () => {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <RingLoader color="#A836FF" loading={true} size={50} />
    </div>
  );
};

export default Spinner;
