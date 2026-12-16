export interface ClinicModules {
    dashboard: boolean;
    patients: boolean;
    doctors: boolean;
    appointments: boolean;
    billing: boolean;
    pharmacy: boolean;
    laboratory: boolean;
    settings: boolean;
}

export const defaultModules: ClinicModules = {
    dashboard: true,
    patients: true,
    doctors: true,
    appointments: true,
    billing: true,
    pharmacy: false,
    laboratory: false,
    settings: true,
};