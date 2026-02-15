package io.cryptoguard.security_api.controller;

import io.cryptoguard.security_api.dto.GoPlusResponse;
import io.cryptoguard.security_api.service.GoPlusService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class SecurityController {

    private final GoPlusService goPlusService;

    public SecurityController(GoPlusService goPlusService) {
        this.goPlusService = goPlusService;
    }

    @GetMapping("/check")
    public String check(@RequestParam String target, @RequestParam String chainName) {
        return goPlusService.checkAddress(target, chainName);
    }
}