package vn.edu.uet.booking;

import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/room-equipment")
public class RoomEquipmentController {
    private final RoomEquipmentService equipment;

    private final OperatorRoomService rooms;

    public RoomEquipmentController(RoomEquipmentService equipment,OperatorRoomService rooms) {
        this.equipment=equipment;
        this.rooms=rooms;
    }

    @GetMapping("/{room}/lock")
    public Map<String,Object> lockState(@AuthenticationPrincipal User user,@PathVariable long room) {
        return rooms.state(user,room);
    }

    @PutMapping("/{room}/lock")
    public Map<String,Object> lock(@AuthenticationPrincipal User user,@PathVariable long room,
                                  @Valid @RequestBody OperatorRoomService.LockCommand input) {
        return rooms.update(user,room,input);
    }

    @PutMapping("/{room}/management/{type}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void manage(@AuthenticationPrincipal User user,@PathVariable long room,@PathVariable String type,
                       @Valid @RequestBody RoomEquipmentService.Management input) { equipment.manage(user,room,type,input); }

    @GetMapping("/summaries")
    public List<Map<String,Object>> summaries(@AuthenticationPrincipal User user) { return equipment.summaries(user); }

    @GetMapping
    public List<Map<String,Object>> rooms(@AuthenticationPrincipal User user) { return equipment.operatorRooms(user); }

    @GetMapping("/{room}")
    public Map<String,Object> detail(@AuthenticationPrincipal User user,@PathVariable long room) {
        return equipment.detail(user,room);
    }

    @PutMapping("/{room}/catalog/{type}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void catalog(@AuthenticationPrincipal User user,@PathVariable long room,@PathVariable String type,
                        @Valid @RequestBody RoomEquipmentService.Catalog input) { equipment.catalog(user,room,type,input); }

    @PutMapping("/{room}/inventory/{type}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void inventory(@AuthenticationPrincipal User user,@PathVariable long room,@PathVariable String type,
                          @Valid @RequestBody RoomEquipmentService.Inventory input) { equipment.inventory(user,room,type,input); }
}
