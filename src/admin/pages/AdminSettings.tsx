import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAdminAuth } from "@/admin/context/AdminAuthContext";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const AdminSettings = () => {
  const { user, logout } = useAdminAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      toast({
        variant: "destructive",
        title: "Weak password",
        description: "Use at least 8 characters.",
      });
      return;
    }
    if (password !== confirm) {
      toast({
        variant: "destructive",
        title: "Mismatch",
        description: "Password confirmation does not match.",
      });
      return;
    }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      toast({ variant: "destructive", title: "Update failed", description: error.message });
      return;
    }
    setPassword("");
    setConfirm("");
    toast({ title: "Password updated", description: "Your Super Admin password was changed." });
  };

  const handleLogout = async () => {
    await logout();
    navigate("/auth", { replace: true });
  };

  return (
    <div className="max-w-xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Admin settings</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Profile and session controls for the signed-in Super Admin.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card p-6 space-y-2">
        <p className="text-sm text-muted-foreground">Signed in as</p>
        <p className="font-medium text-foreground">{user?.email}</p>
        <p className="text-xs text-muted-foreground font-mono">User ID: {user?.id}</p>
        <p className="text-xs text-muted-foreground">
          Privilege: app_metadata.role (server-controlled). Demo accounts cannot hold Super Admin.
        </p>
      </div>

      <form onSubmit={handlePasswordUpdate} className="rounded-lg border border-border bg-card p-6 space-y-4">
        <h2 className="font-semibold text-foreground">Change password</h2>
        <div className="space-y-2">
          <Label htmlFor="new-password">New password</Label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm-password">Confirm password</Label>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Update password"}
        </Button>
      </form>

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive">Log out</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End Super Admin session?</AlertDialogTitle>
            <AlertDialogDescription>
              You will need to sign in again at the unified login page.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleLogout()}>Log out</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AdminSettings;
