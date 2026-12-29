package tc.wo.limdh.offidia;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OffidiaCredentials.class);
        registerPlugin(OffidiaUpdate.class);
        registerPlugin(OffidiaReminders.class);
        super.onCreate(savedInstanceState);
    }
}
