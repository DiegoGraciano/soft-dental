import { useEffect, useState } from "react"
import { AnimatePresence } from "framer-motion"
import { getStaffAccessToken } from "../auth/provider"
import AgendaCalendar from "./appointments/AgendaCalendar"
import ClinicalRecord from "./clinical-record/ClinicalRecord"
import Dashboard from "./dashboard/Dashboard"
import ManagementPage from "./management/ManagementPage"
import PatientDeactivateDialog from "./patients/PatientDeactivateDialog"
import PatientForm from "./patients/PatientForm"
import PortalEditor from "./portal/PortalEditor"
import { Sidebar, Topbar } from "./shell/AdminShell"
import type { Appointment, ClinicRole } from "./shared/model"
import { neonClinical, neonClinicalRequest } from "./shared/neon-clinical"

export default function AdminDashboard({ onLogout, initialAccess }: {
  onLogout: () => void
  initialAccess?: { role: ClinicRole; clinicalEnabled: boolean }
}) {
  const [active, setActive] = useState("dashboard")
  const [showPatientForm, setShowPatientForm] = useState(false)
  const [patientToEditId, setPatientToEditId] = useState<string>()
  const [patientToDeactivate, setPatientToDeactivate] = useState<{
    id: string
    name: string
  } | null>(null)
  const [currentPatient, setCurrentPatient] = useState<Appointment | null>(null)
  const [legacyAgenda, setLegacyAgenda] = useState(false)
  const [clinicalRole, setClinicalRole] = useState(initialAccess?.role)
  const [clinicalEnabled, setClinicalEnabled] = useState(initialAccess?.clinicalEnabled ?? !neonClinical)
  const canOpenRecord = clinicalEnabled && (!neonClinical || clinicalRole === "admin" || clinicalRole === "doctor")
  const canEditPortal = !neonClinical || clinicalRole === "admin" || clinicalRole === "doctor"
  useEffect(() => {
    if (!neonClinical || initialAccess) return
    const controller = new AbortController()
    void neonClinicalRequest<{ role: ClinicRole; clinicalEnabled: boolean }>("staff/access", undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setClinicalRole(result.role)
          setClinicalEnabled(result.clinicalEnabled)
        }
      })
      .catch(() => { if (!controller.signal.aborted) setClinicalRole(undefined) })
    return () => controller.abort()
  }, [initialAccess])

  const pageTitle = currentPatient
    ? "Expediente clínico"
    : active === "dashboard"
      ? "Panel de control"
      : active === "patients"
        ? "Pacientes y expedientes"
        : active === "agenda"
          ? "Agenda de citas"
          : active === "services"
            ? "Servicios y precios"
            : "Configuración"

  const handleNavigation = (value: string) => {
    if ((value === "patients" && !clinicalEnabled) ||
      (["portal", "services", "settings"].includes(value) && !canEditPortal)) return
    setActive(neonClinical && ["services", "settings"].includes(value) ? "portal" : value)
    setCurrentPatient(null)
    setLegacyAgenda(false)
  }

  return (
    <div className="min-h-screen bg-[#F4F7F9] text-[#183247]">
      <Sidebar
        active={active}
        onChange={handleNavigation}
        onLogout={onLogout}
        role={clinicalRole}
        showPatients={clinicalEnabled}
        showPortal={canEditPortal}
        neon={neonClinical}
      />
      <div className={active === "agenda" && !legacyAgenda ? "min-w-0 lg:ml-[252px]" : "lg:ml-[252px]"}>
        {active !== "agenda" && active !== "portal" && (!neonClinical || active !== "dashboard" || clinicalEnabled) && <Topbar
          title={pageTitle}
          onNewPatient={() => {
            setPatientToEditId(undefined)
            setShowPatientForm(true)
          }}
        />}
        {active === "agenda" && !currentPatient && !neonClinical && <div className="px-4 pt-4 sm:px-7">
          <button type="button" className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-[#2457F5]" onClick={() => setLegacyAgenda(value => !value)}>
            {legacyAgenda ? "Ver calendario de Neon" : "Ver agenda anterior (Supabase)"}
          </button>
        </div>}
        {currentPatient ? (
          <ClinicalRecord
            key={`${currentPatient.patientId}:${currentPatient.databaseId ?? "directory"}`}
            patient={currentPatient}
            onBack={() => setCurrentPatient(null)}
          />
        ) : active === "dashboard" && !neonClinical ? (
          <Dashboard
            onOpenRecord={setCurrentPatient}
            onViewAgenda={() => handleNavigation("agenda")}
          />
        ) : (active === "agenda" && !legacyAgenda) || (neonClinical && active === "dashboard") ? (
          <AgendaCalendar getToken={getStaffAccessToken} patientDirectory={neonClinical && clinicalEnabled}
            onOpenRecord={neonClinical && canOpenRecord ? item => {
              if (!item.patientId) return
              setCurrentPatient({
                id: item.recordNumber ?? 0, patientId: item.patientId, databaseId: item.id,
                name: item.name, time: "", initials: item.name.split(" ").slice(0, 2).map(part => part[0]).join("").toUpperCase(),
                age: 0, service: "Expediente clínico", detail: "", status: "En espera", color: "#D9EAF3",
              })
            } : undefined} />
        ) : active === "portal" ? (
          <PortalEditor getToken={getStaffAccessToken} />
        ) : (
          <ManagementPage
            section={active}
            onOpenRecord={setCurrentPatient}
            neonRole={clinicalRole}
            onNewPatient={() => {
              setPatientToEditId(undefined)
              setShowPatientForm(true)
            }}
            onEditPatient={(patientId) => {
              setPatientToEditId(patientId)
              setShowPatientForm(true)
            }}
            onDeactivatePatient={(patient) => {
              if (!patient.patientId) return
              setPatientToDeactivate({
                id: patient.patientId,
                name: patient.name,
              })
            }}
          />
        )}
      </div>
      <AnimatePresence>
        {showPatientForm && (
          <PatientForm
            patientId={patientToEditId}
            onClose={() => {
              setShowPatientForm(false)
              setPatientToEditId(undefined)
            }}
          />
        )}
        {patientToDeactivate && (
          <PatientDeactivateDialog
            patient={patientToDeactivate}
            onClose={() => setPatientToDeactivate(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
