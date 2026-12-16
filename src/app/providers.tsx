
import React, { ReactNode } from "react";
import { ConfigProvider } from "antd";

import { AuthProvider } from "../contexts/AuthContext";
import { StaffAccessProvider } from "../contexts/StaffAccessContext";

interface AppProvidersProps {
    children: ReactNode;
}

const AppProviders: React.FC<AppProvidersProps> = ({ children }) => {
    return (
        <ConfigProvider>
            <AuthProvider>
                <StaffAccessProvider>
                    {children}
                </StaffAccessProvider>
            </AuthProvider>
        </ConfigProvider>
    );
};

export default AppProviders;
