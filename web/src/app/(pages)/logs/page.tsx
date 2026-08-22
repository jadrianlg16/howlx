import RestrictedAccess from "@/app/_components/auth/restrictedAccess";
import CallStatsDashboard from "@/app/_components/logs/CallStatsDashboard";
import { auth } from "@/server/auth";
import CallLogsTable from "howl/app/_components/logs/callLogsTable";

const LogCalls = async () => {
    const session = await auth();
    if (!session?.user) {
        return (
            <RestrictedAccess />
        )
    }
    
    return (
        <div className="flex flex-col items-center gap-6 px-4 md:px-0 pt-6 md:pt-20">
            <CallStatsDashboard />
            <CallLogsTable />

            {/* <div className="bg-black w-80 h-2/3"></div> */}
        </div>
    )
}

export default LogCalls;